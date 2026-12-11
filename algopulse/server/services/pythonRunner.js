const { spawn } = require('child_process');
const path = require('path');

const TRACER_DIR = path.resolve(__dirname, '../../tracer');

/**
 * Run a Python tracer script with JSON stdin and return parsed JSON output.
 * @param {string} scriptName
 * @param {object} payload
 * @param {number} timeoutMs
 * @returns {Promise<any>}
 */
function runPythonScript(scriptName, payload, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(TRACER_DIR, scriptName);
    const python = process.env.ALGOPULSE_PYTHON || 'python3';
    const child = spawn(python, ['-X', 'utf8', scriptPath], {
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      cwd: TRACER_DIR,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let finished = false;

    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        child.kill('SIGKILL');
        reject(new Error(`Python execution timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });

    child.on('error', (err) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on('close', (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);

      if (code !== 0 && !stdout.trim()) {
        return reject(new Error(stderr.trim() || `Python exited with code ${code}`));
      }

      try {
        const parsed = JSON.parse(stdout.trim());
        resolve(parsed);
      } catch (parseErr) {
        reject(new Error(`Failed to parse Python output: ${parseErr.message} | stderr: ${stderr}`));
      }
    });

    child.stdin.on('error', () => {
      // The close/error handler reports early child exits, including spawn failures.
    });
    child.stdin.end(JSON.stringify(payload || {}));
  });
}

module.exports = { runPythonScript };
