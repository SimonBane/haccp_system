export type Progress = { total: number; done: number; deviations: number };

export type ProgressStatus = "passed" | "deviations" | "remaining";

export type ProgressSegment = {
  status: ProgressStatus;
  count: number;
  /** Where it begins and how long it is, in percent of the whole. */
  start: number;
  percent: number;
};

export function progressSegments({
  total,
  done,
  deviations,
}: Progress): ProgressSegment[] {
  const passed = done - deviations;
  const segment = (status: ProgressStatus, count: number, before: number) => ({
    status,
    count,
    start: (before / total) * 100,
    percent: (count / total) * 100,
  });

  return [
    segment("passed", passed, 0),
    segment("deviations", deviations, passed),
    segment("remaining", total - done, done),
  ];
}
