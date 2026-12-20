# STG-NF 本地视频演示清单

本页记录答辩机上的验收结果，表中的原片和输出文件保存在该机器上。新安装可先从工作台使用自动下载的 `vtest` 样例。

首批包含 20 段独立原片。新增 10 段带帧级标注的 ShanghaiTech 异常测试片和 7 段正常训练片，另保留 01_0162、07_007、vtest。视频库原有的 8 个复用子切片不计入这 20 段。

运行项目根目录的 run_demo.bat，打开 http://127.0.0.1:3110 并进入「本地检测」。在「视频检测」按清单编号搜索，填入起点和终点，然后开始检测。完成后点击「查看报告」。

## 快速演示

- 正常样例用 06_010（0.00–10.24 秒），当次有 233 个可评分帧，生成 0 个告警区间。
- 异常样例用 05_0017（9.88–17.32 秒），133 个标注异常帧中有 133 帧可评分，实际告警命中 0 帧。
- 如需演示告警定位，播放 vtest 的整段报告，首个告警位于 51.60–51.90 秒。vtest 用于阈值校准，缺少逐帧标注。

## 带标注的异常测试片

| 视频 | 推荐区间 | 可评分帧 / 所选帧 | 标注异常帧 | 异常可评分帧 | 命中异常帧 | 告警区间 | 证据 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 01_0139 | 1.96–8.68 秒 | 145 / 168 | 107 | 107 | 0 | 0 | [JSON](../outputs/jobs/5fcea1d4ee86485eb8ee23a5b6ba2a5c.json) · [标注视频](../outputs/jobs/5fcea1d4ee86485eb8ee23a5b6ba2a5c.mp4) |
| 01_0162 | 0.84–7.72 秒 | 92 / 172 | 104 | 71 | 0 | 0 | [JSON](../outputs/jobs/d126364a08de4f068502a7309d8890f7.json) · [标注视频](../outputs/jobs/d126364a08de4f068502a7309d8890f7.mp4) |
| 02_0161 | 1.28–12.96 秒 | 102 / 292 | 220 | 77 | 0 | 0 | [JSON](../outputs/jobs/152d3f0b448a43a29c6334d38c2b828a.json) · [标注视频](../outputs/jobs/152d3f0b448a43a29c6334d38c2b828a.mp4) |
| 03_0033 | 0.60–8.12 秒 | 103 / 188 | 115 | 79 | 0 | 0 | [JSON](../outputs/jobs/3fdb568b1b524f1da66ca875ec990a9d.json) · [标注视频](../outputs/jobs/3fdb568b1b524f1da66ca875ec990a9d.mp4) |
| 04_0011 | 0.00–12.52 秒 | 105 / 313 | 313 | 105 | 0 | 0 | [JSON](../outputs/jobs/58f777a3bbe54c7cbc3f3b14b5a2a6ef.json) · [标注视频](../outputs/jobs/58f777a3bbe54c7cbc3f3b14b5a2a6ef.mp4) |
| 05_0017 | 9.88–17.32 秒 | 163 / 186 | 133 | 133 | 0 | 0 | [JSON](../outputs/jobs/3471cce6900c495aaa424fa04a042777.json) · [标注视频](../outputs/jobs/3471cce6900c495aaa424fa04a042777.mp4) |
| 06_0144 | 0.92–9.52 秒 | 92 / 215 | 140 | 64 | 0 | 0 | [JSON](../outputs/jobs/7d63be0111d84a859777a5d50d3bf0b8.json) · [标注视频](../outputs/jobs/7d63be0111d84a859777a5d50d3bf0b8.mp4) |
| 07_0048 | 5.64–9.64 秒 | 77 / 100 | 52 | 41 | 0 | 0 | [JSON](../outputs/jobs/00188e93541c4f7080db570890e95e6f.json) · [标注视频](../outputs/jobs/00188e93541c4f7080db570890e95e6f.mp4) |
| 08_0080 | 0.00–9.68 秒 | 45 / 242 | 174 | 45 | 0 | 0 | [JSON](../outputs/jobs/5128fca72cfb49989ae2fe432978a207.json) · [标注视频](../outputs/jobs/5128fca72cfb49989ae2fe432978a207.mp4) |
| 10_0038 | 0.00–9.64 秒 | 72 / 241 | 227 | 72 | 0 | 0 | [JSON](../outputs/jobs/2ede4db63be2493988d3e830f3612499.json) · [标注视频](../outputs/jobs/2ede4db63be2493988d3e830f3612499.mp4) |
| 12_0173 | 0.60–8.16 秒 | 82 / 189 | 116 | 57 | 0 | 0 | [JSON](../outputs/jobs/5b7c44a7d6684ade82cd42978285d0de.json) · [标注视频](../outputs/jobs/5b7c44a7d6684ade82cd42978285d0de.mp4) |

## 正常训练片与校准样例

| 视频 | 用途 | 推荐区间 | 可评分帧 / 所选帧 | 告警区间 | 证据 |
| --- | --- | ---: | ---: | ---: | --- |
| 01_044 | 正常训练 | 0.00–15.00 秒 | 273 / 375 | 0 | [JSON](../outputs/jobs/a9fa78f6866c446db16f0a4991c7a0d8.json) · [标注视频](../outputs/jobs/a9fa78f6866c446db16f0a4991c7a0d8.mp4) |
| 02_014 | 正常训练 | 0.00–10.08 秒 | 229 / 252 | 0 | [JSON](../outputs/jobs/e12e92c78a3c4ac580e06496252e451b.json) · [标注视频](../outputs/jobs/e12e92c78a3c4ac580e06496252e451b.mp4) |
| 03_006 | 正常训练 | 0.00–11.08 秒 | 146 / 277 | 0 | [JSON](../outputs/jobs/035e785fc4c7491da98d265e65d24809.json) · [标注视频](../outputs/jobs/035e785fc4c7491da98d265e65d24809.mp4) |
| 04_006 | 正常训练 | 0.00–13.12 秒 | 253 / 328 | 0 | [JSON](../outputs/jobs/f68de94345a44bcfb1939efd23d63955.json) · [标注视频](../outputs/jobs/f68de94345a44bcfb1939efd23d63955.mp4) |
| 05_008 | 正常训练 | 0.00–15.00 秒 | 321 / 375 | 0 | [JSON](../outputs/jobs/e72f6119bbe24a3280b8e3ca83631519.json) · [标注视频](../outputs/jobs/e72f6119bbe24a3280b8e3ca83631519.mp4) |
| 06_010 | 正常训练 | 0.00–10.24 秒 | 233 / 256 | 0 | [JSON](../outputs/jobs/2e42baf52b444bb9ba330ae37c80ad5d.json) · [标注视频](../outputs/jobs/2e42baf52b444bb9ba330ae37c80ad5d.mp4) |
| 07_004 | 正常训练 | 0.00–14.08 秒 | 255 / 352 | 0 | [JSON](../outputs/jobs/97817985acf646f99616fc748aa23bb3.json) · [标注视频](../outputs/jobs/97817985acf646f99616fc748aa23bb3.mp4) |
| 07_007 | 正常训练 | 0.00–8.08 秒 | 160 / 202 | 0 | [JSON](../outputs/jobs/ff89e456c7444fa1ba05841aa286ac55.json) · [标注视频](../outputs/jobs/ff89e456c7444fa1ba05841aa286ac55.mp4) |
| vtest | 校准示例 | 0.00–79.50 秒 | 213 / 795 | 1 | [JSON](../outputs/jobs/943efcdb6ff446e694ed4003e210f49d.json) · [标注视频](../outputs/jobs/943efcdb6ff446e694ed4003e210f49d.mp4) |

## 验收记录与来源

- 20 段均通过工作台 API 的视频发现、原帧预览、可跳播视频读取、指定区间 GPU 推理、结果回读及带骨架结果视频读取。11 段异常片逐段核对了所选区间的原始帧号和帧级标注。[逐段验收 JSON](../outputs/demo-clip-validation.json)
- 20 段都在 Chrome 工作台搜索、选中并实际播放。另用异常片 01_0139 和正常片 01_044 从界面填写区间、提交检测并打开报告。
- 本轮使用既有阈值 7.14。11 段异常测试片中，0 段至少命中 1 帧异常，11 段未命中任何标注异常帧。0 段异常测试片在非异常帧产生告警，8 段正常训练片中 0 段产生告警。表中的覆盖率和命中情况仅对应这次所选区间。
- 异常片采用 ShanghaiTech 测试帧与本地官方帧掩码。正常样本按 ShanghaiTech 原始训练编号核对来源，用于正常流程演示。原始画面存放在本机视频库。 [数据集主页](https://svip-lab.github.io/dataset/campus_dataset.html) · [测试帧镜像](https://www.kaggle.com/datasets/nikanvasei/shanghaitech-campus-dataset-test) · [训练帧镜像](https://www.kaggle.com/datasets/nikanvasei/shanghaitech-campus-dataset) · [OpenCV vtest](https://github.com/opencv/opencv/blob/4.x/samples/data/vtest.avi)
