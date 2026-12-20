# STG-NF-VP

An independently runnable course project for human-pose video anomaly detection. The model, pose segmentation, optimization, and frame-level scoring follow the official [orhir/STG-NF](https://github.com/orhir/STG-NF) implementation. The local Next.js dashboard borrows the workflow shell, stage progress, and trace-terminal interaction patterns from the user's `csy` AgentProof project.

## Quick start

1. Install Python 3.12, `uv`, Node.js 24, and `pnpm`.
2. Run `uv sync` to create the project-local Python environment and install the RTX 50-series-compatible PyTorch CUDA 12.8 wheels.
3. Run `uv run stgnf prepare` to download and validate the official pose/ground-truth package, then cache YOLO11n-Pose.
4. Run `pnpm install` and then `run_demo.bat` to start the local Python API and the Next.js dashboard.
5. Run `uv run stgnf train` for the official eight-epoch training configuration. Use `uv run stgnf evaluate --checkpoint checkpoints/ShanghaiTech_85_9.tar` to check the official scoring path when that checkpoint is available.

The official pose/GT archive is linked from the upstream README. If its Google Drive link is unavailable, download the official ZIP when access is restored and run `uv run stgnf prepare --archive <path-to-zip>`. The 107 official frame masks from the upstream repository are copied into the local data directory during setup. RGB video is distributed separately by ShanghaiTech. Put raw videos or extracted test-frame folders under `data/ShanghaiTech/videos/` for the clip gallery. Set `STGNF_DATA_ROOT` to use another data directory. Model weights, dataset payloads, generated videos, and reports are intentionally kept out of Git.

## Project layout

- `args.py`, `dataset.py`, `models/`, and `utils/` contain the official STG-NF training/evaluation implementation, with small compatibility fixes for current NumPy, Matplotlib, and PyTorch releases.
- `stgnf_app/` owns data checks, local inference, job state, and command-line orchestration.
- `apps/main-platform/` contains the standalone Next.js presentation workspace, using the same React/TypeScript, Next App Router, ECharts, Lucide, and Swiss-style dashboard language as csy.

## Important commands

```powershell
uv run stgnf prepare
uv run stgnf prepare --archive D:\Downloads\official-stgnf-data.zip
uv run stgnf check-data
uv run stgnf train
uv run stgnf evaluate --checkpoint data/exp_dir/ShanghaiTech/<run>/checkpoint_best.pth.tar
uv run stgnf index-clips
uv run stgnf serve
uv run python -m unittest discover -s tests -v
pnpm type-check
pnpm build
```

The application only binds to `127.0.0.1`. Its browser terminal renders structured inference progress and never accepts arbitrary shell commands.
