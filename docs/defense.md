# STG-NF-VP 期末答辩

## 开场与操作

双击项目根目录的 run_demo.bat，浏览器打开 http://127.0.0.1:3110 。点击右下角“本地检测”进入工作台。桌面演示建议使用 1280×720 或更大的视口。

1. 首分钟进入“训练实验”，展示自训文件名、模型指纹、损失和测试集结果。训练在答辩前完成。说明作者提供的是训练代码与姿态数据，本机从头训练了模型。
2. 回到“视频检测”，从视频库选择 01_0162，或者导入一段普通本地视频。按秒选取区间，点击“开始检测”。本地导入会把文件保存在 data/ShanghaiTech/videos/imports，最大 2 GiB，不会上传至外部服务。
3. 检测时切到“模型剖析”，点击人体姿态、时空骨架、可逆变换、姿态似然和时间定位。每个节点可查阅 Python 源码快照。切回检测查看同一任务的终端日志。
4. 点击“查看报告”，先说覆盖率，再说结论。定位最高分时核对原视频帧号、骨架与标注，使用上一帧、下一帧检查边界。对未标注视频不报 AUC。
5. 按[演示视频清单](demo-clips.md)换一段正常训练样例或带帧级标注的异常测试片。按视频编号搜索，使用清单里的推荐起止时间。保留时间讨论漏报、姿态提取误差和阈值泛化。实际耗时取决于片长、分辨率与人数。

## 复现证据

[原论文](https://openaccess.thecvf.com/content/ICCV2023/papers/Hirschorn_Normalizing_Flows_for_Human_Pose_Anomaly_Detection_ICCV_2023_paper.pdf) · [作者实现](https://github.com/orhir/STG-NF) · [随仓库提供的训练报告](../demo_assets/eval_summary.json)

官方训练姿态 330 段，测试姿态与掩码各 107 份。种子 42，RTX 5060 Laptop，PyTorch 2.11.0+cu128。24 帧窗口，训练步长 6，批量 256，K=8，L=1，R=3，初始学习率 0.0005，指数衰减 0.99。以训练损失选择第 8 轮权重，Loss 由 2.45385 降至 0.91432。

| 条件 | 视频数 | 帧数 | 帧级 Micro AUC |
|---|---:|---:|---:|
| 自训 ShanghaiTech | 107 | 40,791 | 85.96% |
| 自训 ShanghaiTech-HR | 101 | 38,697 | 87.32% |
| 作者权重本机复测 ShanghaiTech | 107 | 40,791 | 85.94% |

自训模型 SHA-256 为 b7a9bc93046ce6cac78a94abf6d4ceab87aab7f6d70e12bb473b658d01b1c4ab。重载同一权重后，全测试集分数的最大绝对差为 0。HR 是单独的评测子集。Micro AUC 描述合并帧的排序能力，0.02 个百分点的差距不能证明模型更优。

## 现场检测与漏报

视频推理使用 YOLO11l-Pose（`imgsz=1280`、`conf=0.15`）与监控场景 ByteTrack 配置。双肩中点补颈部，重排为 18 关节。同一轨迹内两端均有有效姿态的 1–2 帧空洞在评分前线性插值，每人 24 帧输入形状为 2 × 24 × 18。标注视频沿用原始检测框与姿态。可逆流用潜变量密度与雅可比行列式计算每维负对数似然。训练与检测均采用正常类先验。窗口中心取得分，多人取最大值，连续有效区间内平滑。未评分位置为 null，图中留白。区间用相对帧索引 [start, stop)，加 first_frame 后对应原片。

| 素材 | 可评分 | 覆盖率 | 解释 |
|---|---:|---:|---|
| 07_007 | 160/202 | 79.2% | 正常训练样例，仅验证运行流程 |
| 01_0162 | 92/193 | 47.7% | 测试样例，104 个异常帧里仅 71 帧可评分 |

01_0162 的 33 个标注异常帧没有分数，另 71 个异常帧虽有分数却未超过阈值。旧版使用默认零均值先验，最高分 8.91 低于当时阈值 15.92。对齐 Trainer.test 的正常类先验后，本机复测最高分约 2.56，低于重新校准的 7.14。两个版本都漏报。保留[历史记录](../outputs/jobs/2c746d228df64de08d08bc257ef2ac7a.json)与[当前记录](../outputs/jobs/a2f8baed1c934a9ea0a5fee712306d9b.json)。标签只在推理结束后用于核对。

上面的历史记录使用 [OpenCV vtest.avi](https://github.com/opencv/opencv/blob/4.x/samples/data/vtest.avi) 的 213 个有效帧校准。视频抽帧观察为行人场景，未逐帧人工标注。升级后使用独立正常验证集重新校准，取第 99 百分位，连续 3 帧超阈才告警。严禁用测试集标签调阈值。

## 可复现操作

在项目根目录执行。已有模型时无需再训练，换权重后需重新校准。复测时建议设置独立 STGNF_OUTPUT_ROOT，保留原报告。

~~~powershell
uv run stgnf check-data
uv run stgnf train --seed 42
uv run python -m stgnf_app.calibrate
pnpm type-check
pnpm --filter main-platform lint
pnpm build
.venv\Scripts\python.exe -m unittest discover -s tests
~~~

默认启动脚本使用 3110 和 8881 端口。服务启动后可运行 pnpm --filter main-platform test:e2e。需有 Playwright Chromium 或设置 CHROME_PATH，测试以两段课程素材及当前权重为验收样本。数据、校准文件、自训权重和实验输出由本地文件夹保存，另行交付时需一起打包。
