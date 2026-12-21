# STG-NF-VP

STG-NF-VP reproduces and evaluates pose-based video anomaly detection on ShanghaiTech Campus. The benchmark learns normal human motion from the official training split and reports frame-level Micro AUC against the labeled test split. The evidence for each run is its checkpoint, training history, frame scores, and evaluation report.

The benchmark uses the pose tracks released by [orhir/STG-NF](https://github.com/orhir/STG-NF) and reports ShanghaiTech and ShanghaiTech-HR Micro AUC. The local demo applies YOLO11l-Pose at `imgsz=1280` and `conf=0.15`, uses a surveillance-specific ByteTrack configuration, and fills gaps of up to two frames within each track for STG-NF scoring. Calibrating an RGB alert threshold requires separate normal validation clips.

## Windows 快速体验

1. 安装 Git、[Node.js 24](https://nodejs.org/)、[uv](https://docs.astral.sh/uv/getting-started/installation/)，并确保终端能运行 `pnpm`。可在安装 Node.js 后执行 `npm install -g pnpm@10.6.1`。
2. 克隆本仓库，双击 [run_demo.bat](run_demo.bat)。首次运行需联网安装依赖、下载 YOLO11l-Pose 姿态权重。脚本会安装随仓库提供的自训权重、演示校准以及 8 段精选演示视频（4 段异常测试片段 + 4 段正常训练片段，位于 `demo_assets/clips/`，总计约 7.8 MB），并在视频库仍为空时下载 [OpenCV 行人样例](https://github.com/opencv/opencv/blob/4.x/samples/data/vtest.avi)。脚本保留已有的本地权重与视频。
3. 打开 [本机平台](http://127.0.0.1:3110)，进入“本地检测”。选择 `vtest`（可先检测 10–40 秒），或导入一段本地视频。如果本机已准备课程演示库，按 [演示视频清单](docs/demo-clips.md) 搜索编号和推荐区间。“模型剖析”和“训练实验”可从工作台打开。可用 CPU 检测，支持 CUDA 的 NVIDIA 显卡可以加速。

首次安装可能需要较长时间。网页使用本机 8881 端口的推理服务，请保留启动窗口。拉取更新后关闭原窗口，再次双击启动脚本，脚本会刷新依赖并重新构建网页。复训和重新评测需另行下载官方姿态与标签数据，复训需要 CUDA，见下节。

[答辩提纲、指标说明与验收记录](docs/defense.md) · [组件迁移清单](docs/migration.md)

## 重新训练与评测

1. Install Python 3.12, `uv`, Node.js 24, and `pnpm`.
2. Run `uv sync` to create the project-local Python environment and install the RTX 50-series-compatible PyTorch CUDA 12.8 wheels.
3. Run `uv run stgnf prepare` to download and validate the official pose/ground-truth package, then cache YOLO11l-Pose.
4. Run `pnpm install --frozen-lockfile` and `pnpm build`.
5. Run `uv run stgnf check-data` to verify the train and test tracks and their ground truth, then run `uv run stgnf train --seed 42` for the eight-epoch baseline. The trainer selects the checkpoint by training loss and evaluates that checkpoint on the test split.

6. For alerts, place independently reviewed normal videos in `data/ShanghaiTech/videos/validation/`, then run `uv run python -m stgnf_app.calibrate`. Recalibrate after changing the pose pipeline or STG-NF checkpoint. The app displays scores and coverage when the calibration fingerprints do not match the installed weights. Launch `run_demo.bat` after training.

The [official pose and ground-truth ZIP](https://drive.google.com/file/d/1o9h3Kh6zovW4FIHpNBGnYIRSbGCu-qPt/view) contains artifacts for multiple datasets. Use `uv run stgnf prepare --archive <path-to-zip>` to import the ShanghaiTech tracks for 330 training clips, 107 test clips, and 107 test masks. RGB video is distributed separately by [ShanghaiTech](https://svip-lab.github.io/dataset/campus_dataset.html). Put raw videos or extracted test-frame folders under `data/ShanghaiTech/videos/` for the clip gallery. Set `STGNF_DATA_ROOT` to use another data directory. Git carries the demo checkpoint, demo calibration, and training summary in `demo_assets/`. Downloaded data, local videos, and generated reports stay on each computer.

## Project layout

- `args.py`, `dataset.py`, `models/`, and `utils/` contain the official STG-NF training/evaluation implementation, with small compatibility fixes for current NumPy, Matplotlib, and PyTorch releases.
- `stgnf_app/` owns data checks, local inference, job state, and command-line orchestration.
- `apps/main-platform/` contains the standalone Next.js presentation workspace, using the same React/TypeScript, Next App Router, ECharts, Lucide, and Swiss-style dashboard language as csy.

## Important commands

```powershell
uv run stgnf prepare
uv run stgnf prepare --archive D:\Downloads\official-stgnf-data.zip
uv run stgnf check-data
uv run stgnf train --seed 42
uv run stgnf evaluate --checkpoint checkpoints/ShanghaiTech_85_9.tar
uv run stgnf evaluate --checkpoint checkpoints/stgnf-shanghaitech-best.pth.tar
uv run stgnf index-clips
uv run stgnf serve
uv run python -m unittest discover -s tests -v
pnpm type-check
pnpm build
```

The application only binds to `127.0.0.1`. Its browser terminal renders structured inference progress and never accepts arbitrary shell commands.
