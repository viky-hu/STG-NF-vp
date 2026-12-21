from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import Mock

from stgnf_app import clips


def test_concurrent_discovery_and_resolve_share_one_scan(tmp_path, monkeypatch):
    monkeypatch.setattr(clips, "VIDEO_ROOT", tmp_path)
    path = tmp_path / "demo.mp4"
    path.touch()
    clip = {"id": "demo", "relative_path": path.name}
    scan = Mock(return_value=[clip])
    monkeypatch.setattr(clips, "_scan_clips", scan)

    workers = 4
    barrier = Barrier(workers)

    def discover(index):
        barrier.wait(timeout=5)
        if index % 2:
            return clips.resolve_clip("demo")[0]
        return clips.discover_clips()[0]

    with ThreadPoolExecutor(max_workers=workers) as executor:
        entries = list(executor.map(discover, range(workers)))

    assert entries == [clip] * workers
    entries[0]["id"] = "changed"
    assert clips.discover_clips() == [clip]
    scan.assert_called_once_with()


def test_clip_discovery_refreshes_on_request_and_after_ttl(tmp_path, monkeypatch):
    monkeypatch.setattr(clips, "VIDEO_ROOT", tmp_path)
    clock = Mock(return_value=0.0)
    monkeypatch.setattr(clips, "monotonic", clock)
    first = {"id": "first"}
    second = {"id": "second"}
    scan = Mock(side_effect=[[], [first], [first, second]])
    monkeypatch.setattr(clips, "_scan_clips", scan)

    assert clips.discover_clips() == []
    assert clips.discover_clips() == []
    assert clips.discover_clips(refresh=True) == [first]
    clock.return_value += clips._CLIP_CACHE_TTL
    assert clips.discover_clips() == [first, second]
    assert scan.call_count == 3
