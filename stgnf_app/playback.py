"""Serve native MP4 or cache a seekable preview for frame folders and other codecs."""

import subprocess
import threading
import uuid
from pathlib import Path

import imageio_ffmpeg

from stgnf_app.clips import FRAME_EXTENSIONS
from stgnf_app.config import OUTPUT_ROOT
from stgnf_app.inference import iter_frames

_encode_lock = threading.Lock()


def playback_file(clip: dict, path: Path, convert: bool = False) -> Path:
    if (
        not convert
        and clip["source"] == "video"
        and path.suffix.lower() in {".mp4", ".m4v"}
    ):
        return path
    cache = OUTPUT_ROOT / "previews"
    cache.mkdir(exist_ok=True, parents=True)
    frames = clip["source"] == "frames"
    stamp = path.stat().st_mtime_ns
    if frames:
        stamp = max(
            [
                stamp,
                *(
                    p.stat().st_mtime_ns
                    for p in path.iterdir()
                    if p.suffix.lower() in FRAME_EXTENSIONS
                ),
            ]
        )
    target = cache / f"{clip['id']}-{stamp}.mp4"
    if target.is_file():
        return target
    with _encode_lock:
        if target.is_file():
            return target
        temp = cache / f"{uuid.uuid4().hex}.mp4"
        cmd = [imageio_ffmpeg.get_ffmpeg_exe(), "-loglevel", "error", "-nostdin"]
        if frames:
            cmd += [
                "-f",
                "rawvideo",
                "-pix_fmt",
                "bgr24",
                "-s",
                f"{clip['width']}x{clip['height']}",
                "-framerate",
                str(clip["fps"]),
                "-i",
                "pipe:0",
            ]
        else:
            cmd += ["-i", str(path)]
        cmd += [
            "-map",
            "0:v:0",
            "-map",
            "0:a:0?",
            "-c:a",
            "aac",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-threads",
            "3",
            "-vf",
            "pad=ceil(iw/2)*2:ceil(ih/2)*2",
            "-pix_fmt",
            "yuv420p",
            "-movflags",
            "+faststart",
            str(temp),
        ]
        try:
            if frames:
                with subprocess.Popen(cmd, stdin=subprocess.PIPE) as proc:
                    assert proc.stdin is not None
                    with proc.stdin as pipe:
                        for frame in iter_frames(
                            path, "frames", range(clip["frame_count"])
                        ):
                            if frame.shape[:2] != (clip["height"], clip["width"]):
                                raise ValueError("帧序列尺寸不一致")
                            pipe.write(frame.tobytes())
                    if proc.wait():
                        raise ValueError("帧序列编码失败")
            else:
                subprocess.run(cmd, check=True)
            temp.replace(target)
        finally:
            temp.unlink(missing_ok=True)
    return target
