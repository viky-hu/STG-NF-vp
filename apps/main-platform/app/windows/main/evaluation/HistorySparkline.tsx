import { useId } from "react";
export function HistorySparkline({
  sparkline,
  threshold,
}: {
  sparkline: (number | null)[];
  threshold: number | null;
}) {
  const id = useId();
  const values = sparkline.filter(
    (v): v is number => v !== null && Number.isFinite(v),
  );
  if (!values.length)
    return (
      <svg viewBox="0 0 120 28">
        <path d="M0 14H120" stroke="#11162240" strokeDasharray="3 3" />
      </svg>
    );
  if (threshold !== null) values.push(threshold);
  const low = Math.min(...values),
    high = Math.max(...values);
  const y = (x: number) =>
    high === low ? 14 : 25 - (22 * (x - low)) / (high - low);
  const d = sparkline
    .map((v, i) =>
      v === null
        ? ""
        : (sparkline[i - 1] == null ? "M" : "L") +
          (2 + (116 * i) / Math.max(1, sparkline.length - 1)) +
          " " +
          y(v) +
          "h0.01",
    )
    .join(" ");
  return (
    <svg
      viewBox="0 0 120 28"
      fill="none"
      strokeWidth="1.6"
      strokeLinecap="round"
      aria-label="异常分数趋势"
    >
      <path d={d} stroke="#3152f4" />
      {threshold !== null && (
        <>
          <clipPath id={id}>
            <rect width="120" height={y(threshold)} />
          </clipPath>
          <path d={d} stroke="#b6323a" clipPath={"url(#" + id + ")"} />
          <path
            d={"M0 " + y(threshold) + "H120"}
            stroke="#b6323a"
            strokeDasharray="3 4"
            strokeWidth="1"
          />
        </>
      )}
    </svg>
  );
}
