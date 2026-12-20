import random
import json
import shutil
from argparse import Namespace
from pathlib import Path
import numpy as np
import torch
from matplotlib import pyplot as plt
from sklearn.metrics import roc_auc_score, roc_curve
from torch.utils.tensorboard import SummaryWriter
from models.STG_NF.model_pose import STG_NF
from models.training import Trainer
from utils.data_utils import trans_list
from utils.optim_init import init_optimizer, init_scheduler
from args import create_exp_dirs
from args import init_parser, init_sub_args
from dataset import get_dataset_and_loader
from utils.train_utils import dump_args, init_model_params
from utils.scoring_utils import get_dataset_scores, smooth_scores
from utils.train_utils import calc_num_of_params
from stgnf_app.config import OUTPUT_ROOT, TRAINED_CHECKPOINT


def main():
    parser = init_parser()
    args = parser.parse_args()

    if args.seed == 999:  # Record and init seed
        args.seed = torch.initial_seed()
        np.random.seed(0)
    else:
        random.seed(args.seed)
        torch.backends.cudnn.deterministic = True
        torch.backends.cudnn.benchmark = False
        torch.manual_seed(args.seed)
        np.random.seed(args.seed)

    args, model_args = init_sub_args(args)
    args.ckpt_dir = create_exp_dirs(args.exp_dir, dirmap=args.dataset)

    pretrained = vars(args).get('checkpoint', None)
    dataset, loader = get_dataset_and_loader(args, trans_list=trans_list, only_test=(pretrained is not None))

    model_args = init_model_params(args, dataset)
    model = STG_NF(**model_args)
    num_of_params = calc_num_of_params(model)
    trainer = Trainer(args, model, loader['train'], loader['test'],
                      optimizer_f=init_optimizer(args.model_optimizer, lr=args.model_lr,
                                                 weight_decay=args.model_weight_decay),
                      scheduler_f=init_scheduler(args.model_sched, lr=args.model_lr, epochs=args.epochs))
    checkpoint = Path(pretrained) if pretrained else Path(args.ckpt_dir) / TRAINED_CHECKPOINT.name
    if not pretrained:
        with SummaryWriter(log_dir=str(Path(args.ckpt_dir) / "tensorboard")) as writer:
            trainer.train(log_writer=writer)
        dump_args(args, args.ckpt_dir)

    trainer.load_checkpoint(checkpoint)
    window_normality = trainer.test()
    metadata = dataset["test"].metadata
    gt_by_clip, score_by_clip = get_dataset_scores(window_normality, metadata, args=args)
    score_by_clip = smooth_scores(score_by_clip)
    normal_labels = np.concatenate(gt_by_clip).astype(np.int8)
    normality_scores = np.concatenate(score_by_clip).astype(np.float64)
    anomaly_labels = 1 - normal_labels
    anomaly_scores = -normality_scores
    auc = roc_auc_score(anomaly_labels, anomaly_scores)
    print(f"{args.dataset} frame-level Micro AUC: {auc * 100:.3f}% ({len(anomaly_labels)} frames)")
    report_dir = OUTPUT_ROOT / "report_assets"
    OUTPUT_ROOT.mkdir(parents=True, exist_ok=True)
    report_dir.mkdir(parents=True, exist_ok=True)
    figure_dir = Path(args.ckpt_dir) / "figures"
    figure_dir.mkdir(parents=True, exist_ok=True)
    history_path = checkpoint.parent / "train_history.json"
    history = json.loads(history_path.read_text(encoding="utf-8")) if history_path.exists() else []
    fpr, tpr, thresholds = roc_curve(anomaly_labels, anomaly_scores)
    roc_points = np.linspace(0.0, 1.0, 101)
    roc_curve_points = np.interp(roc_points, fpr, tpr).tolist()
    clip_names = sorted(path.stem for path in (Path(args.data_dir) / "ShanghaiTech" / "gt" / "test_frame_mask").glob("*.npy"))
    anomaly_scores_by_clip = [-np.asarray(scores, dtype=np.float64) for scores in score_by_clip]
    anomaly_labels_by_clip = [1 - np.asarray(labels, dtype=np.int8) for labels in gt_by_clip]
    example_index = max(range(len(gt_by_clip)), key=lambda index: int(anomaly_labels_by_clip[index].sum()))
    example_name = clip_names[example_index] if example_index < len(clip_names) else f"clip-{example_index + 1}"
    example_scores = anomaly_scores_by_clip[example_index]
    example_labels = anomaly_labels_by_clip[example_index]
    hist_normal, hist_edges = np.histogram(anomaly_scores[normal_labels == 1], bins=40)
    hist_abnormal, _ = np.histogram(anomaly_scores[normal_labels == 0], bins=hist_edges)
    recommended_threshold = float(np.quantile(anomaly_scores[normal_labels == 1], 0.99))
    summary = {
        "dataset": args.dataset,
        "frame_level_micro_auc": float(auc),
        "frame_count": int(normal_labels.size),
        "normal_frame_count": int((normal_labels == 1).sum()),
        "abnormal_frame_count": int((normal_labels == 0).sum()),
        "score_direction": "higher anomaly score means more abnormal",
        "model_parameters": int(sum(parameter.numel() for parameter in model.parameters())),
        "checkpoint": str(checkpoint.resolve()),
        "checkpoint_epoch": int(trainer.start_epoch),
        "training_seed": None if pretrained else args.seed,
        "recommended_alert_threshold": recommended_threshold,
        "alert_threshold_normal_quantile": 0.99,
        "alert_threshold_source": "official_test_normal_frames_diagnostic",
        "clip_count": len(score_by_clip),
        "training_history": history,
        "roc": {"fpr": roc_points.tolist(), "tpr": roc_curve_points},
        "score_histogram": {
            "edges": hist_edges.tolist(),
            "normal": hist_normal.tolist(),
            "abnormal": hist_abnormal.tolist(),
        },
        "example_timeline": {
            "clip": example_name,
            "frame_scores": example_scores.tolist(),
            "anomaly_mask": example_labels.tolist(),
        },
    }
    if args.dataset == "ShanghaiTech":
        hr_args = Namespace(**{**vars(args), "dataset": "ShanghaiTech-HR"})
        hr_labels, hr_scores = get_dataset_scores(window_normality, metadata, args=hr_args)
        hr_labels = np.concatenate(hr_labels)
        hr_auc = roc_auc_score(hr_labels, np.concatenate(smooth_scores(hr_scores)))
        summary["shanghaitech_hr"] = {
            "frame_level_micro_auc": float(hr_auc),
            "frame_count": len(hr_labels),
            "clip_count": len(hr_scores),
        }
        print(f"ShanghaiTech-HR frame-level Micro AUC: {hr_auc * 100:.3f}% ({len(hr_labels)} frames)")
    summary_path = Path(args.ckpt_dir) / "eval_summary.json"
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    (OUTPUT_ROOT / "eval_summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    np.save(Path(args.ckpt_dir) / "frame_scores.npy", anomaly_scores)
    np.save(OUTPUT_ROOT / "frame_scores.npy", anomaly_scores)
    np.savez_compressed(
        OUTPUT_ROOT / "frame_scores_by_video.npz",
        **{clip_names[index] if index < len(clip_names) else f"clip_{index:03d}": scores for index, scores in enumerate(anomaly_scores_by_clip)},
    )

    figure, axis = plt.subplots(figsize=(8, 4.5), constrained_layout=True)
    if history:
        axis.plot([item["epoch"] for item in history], [item["loss"] for item in history], marker="o", color="#3152f4")
    axis.set(title="STG-NF training loss", xlabel="Epoch", ylabel="Negative log likelihood")
    axis.grid(alpha=0.2)
    figure.savefig(figure_dir / "fig1_train_loss.png", dpi=300)
    figure.savefig(report_dir / "fig1_train_loss.png", dpi=300)
    plt.close(figure)

    figure, axis = plt.subplots(figsize=(6, 6), constrained_layout=True)
    axis.plot(fpr, tpr, color="#3152f4", linewidth=2, label=f"Micro AUC {auc:.4f}")
    axis.plot([0, 1], [0, 1], color="#8790a2", linestyle="--", linewidth=1)
    axis.set(title="ShanghaiTech frame-level ROC", xlabel="False positive rate", ylabel="True positive rate")
    axis.legend(frameon=False)
    figure.savefig(figure_dir / "fig2_roc_auc.png", dpi=300)
    figure.savefig(report_dir / "fig2_roc_auc.png", dpi=300)
    plt.close(figure)

    figure, axis = plt.subplots(figsize=(8, 4.5), constrained_layout=True)
    axis.hist(anomaly_scores[normal_labels == 1], bins=hist_edges, alpha=0.62, color="#3152f4", label="Normal frames")
    axis.hist(anomaly_scores[normal_labels == 0], bins=hist_edges, alpha=0.62, color="#c23b42", label="Abnormal frames")
    axis.axvline(recommended_threshold, color="#c23b42", linestyle="--", linewidth=1.2, label="99th percentile of normal frames")
    axis.set(title="Frame anomaly score distribution", xlabel="Negative log-likelihood", ylabel="Frames")
    axis.legend(frameon=False)
    figure.savefig(figure_dir / "fig3_score_dist.png", dpi=300)
    figure.savefig(report_dir / "fig3_score_dist.png", dpi=300)
    plt.close(figure)

    first_clip_length = len(example_scores)
    figure, axis = plt.subplots(figsize=(10, 4.5), constrained_layout=True)
    axis.plot(np.arange(first_clip_length), example_scores, color="#3152f4", linewidth=1.2)
    axis.fill_between(np.arange(first_clip_length), np.min(example_scores), np.max(example_scores), where=example_labels.astype(bool), color="#c23b42", alpha=0.13, step="mid")
    axis.set(title=f"ShanghaiTech example frame timeline · {example_name}", xlabel="Frame", ylabel="Negative log-likelihood")
    axis.grid(alpha=0.2)
    figure.savefig(figure_dir / "fig4_case_timeline.png", dpi=300)
    figure.savefig(report_dir / "fig4_case_timeline.png", dpi=300)
    plt.close(figure)

    if not pretrained:
        TRAINED_CHECKPOINT.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(checkpoint, TRAINED_CHECKPOINT)


if __name__ == '__main__':
    main()
