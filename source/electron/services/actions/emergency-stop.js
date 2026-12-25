'use strict';

/**
 * #20 Emergency Stop Coordinator
 *
 * Halts ALL supported active work & queued steps in one atomic action:
 *   1) Synchronously increments `stopEpoch` so NO next queued step can execute.
 *   2) Immediately cancels every queued local job and marks remaining steps `cancelled`.
 *   3) Halts every registered live lane (Desktop Text Chat, Voice/Work Engine,
 *      Computer Automation sidecar, Mobile pending turn) with bounded timeouts.
 *   4) Honestly records in Action History what had ALREADY been sent/completed vs
 *      what was cleanly stopped before running — never falsely claims reversal!
 */

const crypto = require('node:crypto');

function withBoundedTimeout(fn, timeoutMs = 2500) {
  let timer = null;
  const work = Promise.resolve().then(() => fn());
  return Promise.race([
    work.then((value) => ({ ok: true, value })),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve({ ok: false, error: 'timeout' }), Math.max(50, timeoutMs));
      if (timer && typeof timer.unref === 'function') timer.unref();
    }),
  ]).catch((err) => ({ ok: false, error: String(err?.message || err || 'failed') }))
    .finally(() => { if (timer) clearTimeout(timer); });
}

class EmergencyStopController {
  constructor({
    actionHistory = null,
    lanes = {},
    clock = () => Date.now(),
    laneTimeoutMs = 2500,
    logger = console,
  } = {}) {
    this._history = actionHistory || null;
    this._lanes = lanes || {};
    this._clock = clock;
    this._laneTimeoutMs = Math.max(50, Number(laneTimeoutMs) || 2500);
    this._logger = logger || null;

    this._stopEpoch = 0;
    this._lastStopAt = 0;
    this._lastStopSummary = null;
    this._queue = []; // Pending queued jobs: { id, title, device, projectId, steps, actionId, stopEpoch, cancelled, resolve }
    this._activeRunner = null;
    this._listeners = new Set();
  }

  get stopEpoch() {
    return this._stopEpoch;
  }

  get queuedCount() {
    return this._queue.filter((j) => !j.cancelled).length;
  }

  onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  listenerCount() {
    return this._listeners.size;
  }

  _emit(ev) {
    for (const fn of [...this._listeners]) {
      try { fn(ev); } catch {}
    }
  }

  /**
   * Check whether a job/step created under `jobEpoch` is still permitted to run its next step.
   */
  canProceed(jobEpoch) {
    return Number(jobEpoch) === this._stopEpoch;
  }

  /**
   * Execute a multi-step job sequentially through the Emergency Stop gate.
   * Each step is `{ name, alreadySent?: boolean, run: async () => any }`.
   * If Emergency Stop fires at ANY time before or during a step, NO subsequent step runs,
   * and Action History honestly records completed/already-sent steps vs cancelled steps!
   */
  enqueueJob({ title = 'Queued Task', kind = 'queued_job', device = 'desktop', projectId = '', steps = [] } = {}) {
    const stepList = Array.isArray(steps) ? steps : [];
    const jobEpoch = this._stopEpoch;
    const jobId = `job_${crypto.randomBytes(5).toString('hex')}`;
    const actionId = this._history?.begin({
      id: jobId,
      kind,
      title,
      device,
      projectId,
      stepsTotal: Math.max(1, stepList.length),
      alreadySent: false,
      stopEpoch: jobEpoch,
    }) || jobId;

    return new Promise((resolve) => {
      const job = {
        id: jobId,
        actionId,
        title,
        kind,
        device,
        projectId,
        steps: stepList,
        jobEpoch,
        cancelled: false,
        started: false,
        resolve,
      };
      this._queue.push(job);
      this._emit({ type: 'queued', jobId, queuedCount: this.queuedCount });
      this._drainQueue();
    });
  }

  async _drainQueue() {
    if (this._activeRunner) return;
    while (this._queue.length > 0) {
      const job = this._queue.shift();
      if (!job) continue;

      if (job.cancelled || !this.canProceed(job.jobEpoch)) {
        const remaining = job.steps.length;
        for (const s of job.steps) {
          this._history?.recordStep(job.actionId, { name: s?.name || 'Step', status: 'cancelled', alreadySent: false });
        }
        this._history?.finish(job.actionId, {
          status: 'stopped',
          alreadySent: false,
          stepsCancelled: remaining,
          summaryHi: `Emergency Stop के कारण ${remaining} कतारबद्ध चरण चलने से पहले ही रोक दिए गए।`,
        });
        job.resolve({ ok: false, stopped: true, completedSteps: 0, cancelledSteps: remaining, alreadySent: false });
        continue;
      }

      this._activeRunner = job;
      job.started = true;
      let completedSteps = 0;
      let alreadySent = false;
      let stoppedMidway = false;
      let failedError = '';

      for (let i = 0; i < job.steps.length; i += 1) {
        const step = job.steps[i];
        // STRICT GATE: never run next step after Emergency Stop!
        if (job.cancelled || !this.canProceed(job.jobEpoch)) {
          stoppedMidway = true;
          for (let j = i; j < job.steps.length; j += 1) {
            this._history?.recordStep(job.actionId, {
              name: job.steps[j]?.name || `Step ${j + 1}`,
              status: 'cancelled',
              alreadySent: false,
            });
          }
          break;
        }
        try {
          const out = await step.run({ canProceed: () => !job.cancelled && this.canProceed(job.jobEpoch) });
          const stepSent = Boolean(step.alreadySent || out?.alreadySent);
          if (stepSent) alreadySent = true;
          completedSteps += 1;
          this._history?.recordStep(job.actionId, {
            name: step.name || `Step ${i + 1}`,
            status: stepSent ? 'already_sent' : 'completed',
            alreadySent: stepSent,
            detail: out?.detail || '',
          });
        } catch (err) {
          failedError = String(err?.message || err || 'step_failed');
          this._history?.recordStep(job.actionId, {
            name: step.name || `Step ${i + 1}`,
            status: 'failed',
            alreadySent: false,
            detail: failedError,
          });
          break;
        }
      }

      const cancelledSteps = Math.max(0, job.steps.length - completedSteps - (failedError ? 1 : 0));
      if (stoppedMidway) {
        this._history?.finish(job.actionId, {
          status: 'stopped',
          alreadySent,
          stepsCancelled: cancelledSteps,
          summaryHi: alreadySent
            ? `Emergency Stop: ${completedSteps} चरण पहले ही भेजे जा चुके थे; बाकी ${cancelledSteps} चरण रोक दिए गए।`
            : `Emergency Stop: ${completedSteps} चरण पूरे हुए; बाकी ${cancelledSteps} चरण रोक दिए गए।`,
        });
        job.resolve({ ok: false, stopped: true, completedSteps, cancelledSteps, alreadySent });
      } else if (failedError) {
        this._history?.finish(job.actionId, {
          status: 'failed',
          alreadySent,
          stepsCancelled: cancelledSteps,
          summaryHi: `चरण विफल हुआ (${completedSteps}/${job.steps.length} पूरे)।`,
        });
        job.resolve({ ok: false, stopped: false, error: failedError, completedSteps, cancelledSteps, alreadySent });
      } else {
        this._history?.finish(job.actionId, {
          status: 'completed',
          alreadySent,
          stepsCancelled: 0,
        });
        job.resolve({ ok: true, stopped: false, completedSteps, cancelledSteps: 0, alreadySent });
      }

      this._activeRunner = null;
      this._emit({ type: 'job_settled', jobId: job.id, queuedCount: this.queuedCount });
    }
  }

  /**
   * Trigger global Emergency Stop across all queued jobs AND live lanes!
   */
  async trigger({ reason = 'owner_emergency_stop', source = 'desktop' } = {}) {
    // 1) Synchronously advance stopEpoch so NO next step can start!
    this._stopEpoch += 1;
    const epoch = this._stopEpoch;
    const at = this._clock();

    // 2) Immediately mark active runner & every queued job cancelled
    let cancelledQueuedJobs = 0;
    if (this._activeRunner) {
      this._activeRunner.cancelled = true;
    }
    for (const job of this._queue) {
      if (!job.cancelled) {
        job.cancelled = true;
        cancelledQueuedJobs += 1;
      }
    }

    // 3) Halt all supported live lanes in parallel (bounded timeouts)
    const laneNames = Object.keys(this._lanes);
    const laneResults = {};
    await Promise.all(laneNames.map(async (laneName) => {
      const fn = this._lanes[laneName];
      if (typeof fn !== 'function') return;
      const res = await withBoundedTimeout(() => fn({ reason, source, epoch }), this._laneTimeoutMs);
      laneResults[laneName] = res.ok ? { ok: true, result: res.value } : { ok: false, error: res.error };
    }));

    // 4) Mark any tracked in-flight Action History items honestly as stopped/partially_completed
    const affectedActive = this._history?.markActiveStopped('Emergency Stop') || [];
    const alreadySentItems = affectedActive.filter((a) => a.alreadySent);

    const summary = {
      ok: true,
      epoch,
      at,
      reason,
      source,
      cancelledQueuedJobs,
      affectedActiveCount: affectedActive.length,
      alreadySentCount: alreadySentItems.length,
      lanes: laneResults,
      summaryHi: alreadySentItems.length > 0
        ? `Emergency Stop लागू: ${cancelledQueuedJobs} कतारबद्ध व ${affectedActive.length} चालू काम रोके गए। (${alreadySentItems.length} काम पहले ही भेजे जा चुके थे — वे नीचे साफ़ दिख रहे हैं।)`
        : `Emergency Stop लागू: सभी समर्थित चालू काम (${affectedActive.length}) और कतार (${cancelledQueuedJobs}) तुरंत रोक दिए गए।`,
    };

    this._lastStopAt = at;
    this._lastStopSummary = summary;

    this._history?.recordInstant({
      kind: 'emergency_stop',
      title: 'Emergency Stop (सभी काम रोके गए)',
      device: source === 'mobile' ? 'mobile' : 'desktop',
      status: 'stopped',
      alreadySent: alreadySentItems.length > 0,
      stepsTotal: laneNames.length,
      stepsCompleted: Object.values(laneResults).filter((r) => r.ok).length,
      stepsCancelled: cancelledQueuedJobs,
      summaryHi: summary.summaryHi,
    });

    this._emit({ type: 'emergency_stop', summary });
    return summary;
  }

  getStatus() {
    return {
      stopEpoch: this._stopEpoch,
      lastStopAt: this._lastStopAt,
      activeJobRunning: Boolean(this._activeRunner),
      queuedJobs: this.queuedCount,
      lanesCount: Object.keys(this._lanes).length,
      lastStopSummary: this._lastStopSummary ? { ...this._lastStopSummary } : null,
    };
  }

  dispose() {
    this._stopEpoch += 1;
    if (this._activeRunner) this._activeRunner.cancelled = true;
    for (const j of this._queue) j.cancelled = true;
    this._listeners.clear();
  }
}

module.exports = {
  EmergencyStopController,
};
