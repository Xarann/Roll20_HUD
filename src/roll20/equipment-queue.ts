/** Independent retry chains. A new task supersedes only the same key. */
type EquipmentResult = 'done' | 'aborted' | 'error';
interface EquipmentJob {
  timer: ReturnType<typeof setTimeout> | null;
}
function createHudEquipmentQueue() {
  const jobs = new Map<string, EquipmentJob>();
  function cancel(key: string): void {
    const job = jobs.get(key);
    if (!job) return;
    if (job.timer !== null) clearTimeout(job.timer);
    jobs.delete(key);
  }
  function clear(): void {
    for (const key of jobs.keys()) cancel(key);
  }
  function start(
    key: string,
    delays: readonly number[],
    step: (attempt: number) => boolean,
    complete: (result: EquipmentResult, error?: unknown) => void,
  ): void {
    if (!key || !delays.length) return;
    cancel(key);
    const job: EquipmentJob = { timer: null };
    jobs.set(key, job);
    let attempt = 0;
    function finish(result: EquipmentResult, error?: unknown): void {
      if (jobs.get(key) !== job) return;
      cancel(key);
      complete(result, error);
    }
    function run(): void {
      if (jobs.get(key) !== job) return;
      job.timer = null;
      let keepGoing: boolean;
      try {
        keepGoing = step(attempt);
      } catch (error) {
        finish('error', error);
        return;
      }
      if (jobs.get(key) !== job) return;
      if (!keepGoing) {
        finish('aborted');
        return;
      }
      attempt++;
      if (attempt === delays.length) {
        finish('done');
        return;
      }
      job.timer = setTimeout(run, delays[attempt]);
    }
    // First attempt is immediate: another action must not cancel an unapplied write.
    run();
  }
  return { start, cancel, clear, size: () => jobs.size };
}
