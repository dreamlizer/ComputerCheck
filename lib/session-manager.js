'use strict';

function buildSessionManager({
  state,
  collectRuntimeMetrics,
  analyzeSession,
  reportDir,
  fsRef,
  pathRef,
}) {
  const fs = fsRef || require('fs');
  const path = pathRef || require('path');

  function stopSession(reason = 'manual') {
    if (!state.session || !state.session.running) {
      return null;
    }

    state.session.running = false;
    state.session.endedAt = new Date().toISOString();
    if (state.session.timer) {
      clearInterval(state.session.timer);
      state.session.timer = null;
    }

    const analysis = analyzeSession(state.session, state.systemInfo);
    state.session.analysis = { reason, ...analysis };

    const report = {
      systemInfo: state.systemInfo,
      session: {
        id: state.session.id,
        startedAt: state.session.startedAt,
        endedAt: state.session.endedAt,
        durationMinutes: state.session.durationMinutes,
        samples: state.session.samples,
        analysis: state.session.analysis,
      },
    };

    const fileName = `report-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    const reportPath = path.join(reportDir, fileName);
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf8');
    state.session.reportFile = reportPath;

    return state.session;
  }

  async function startSession(durationMinutes = 30) {
    if (state.session?.running) {
      return false;
    }

    const session = {
      id: `sess-${Date.now()}`,
      running: true,
      startedAt: new Date().toISOString(),
      endedAt: null,
      durationMinutes,
      samples: [],
      analysis: null,
      reportFile: null,
      timer: null,
      sampleLock: false,
    };

    state.session = session;

    const intervalMs = 4000;

    const collectOneSample = async ({ captureErrorSample }) => {
      if (!state.session?.running || state.session.sampleLock) {
        return;
      }

      state.session.sampleLock = true;
      try {
        const metric = await collectRuntimeMetrics();
        if (state.session?.running) {
          state.session.samples.push(metric);
        }
      } catch (err) {
        if (captureErrorSample && state.session?.running) {
          state.session.samples.push({
            t: new Date().toISOString(),
            source: 'sample-error',
            error: String(err?.message || err),
          });
        }
      } finally {
        if (state.session) {
          state.session.sampleLock = false;
        }
      }
    };

    await collectOneSample({ captureErrorSample: false });

    session.timer = setInterval(async () => {
      await collectOneSample({ captureErrorSample: true });

      const elapsedMs = Date.now() - new Date(session.startedAt).getTime();
      if (elapsedMs >= durationMinutes * 60 * 1000) {
        stopSession('auto_timeout');
      }
    }, intervalMs);

    return true;
  }

  return {
    startSession,
    stopSession,
  };
}

module.exports = {
  buildSessionManager,
};
