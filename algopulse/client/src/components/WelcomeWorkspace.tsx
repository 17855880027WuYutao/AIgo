import { useEffect, useRef, useState } from 'react';
import { Activity, ArrowDownRight, ArrowRight } from 'lucide-react';
import './welcomeWorkspace.css';

const DROP_COUNT = 16;
const VERTEX = `
attribute vec2 corner;
void main() { gl_Position = vec4(corner, 0., 1.); }
`;
const FRAGMENT = `
precision mediump float;
uniform vec2 resolution;
uniform float time;
uniform vec4 drops[${DROP_COUNT}];

void main() {
  vec2 screen = gl_FragCoord.xy / resolution;
  vec2 aspect = vec2(resolution.x / resolution.y, 1.);
  vec2 uv = screen * aspect;
  vec2 slope = vec2(0.);
  for (int i = 0; i < ${DROP_COUNT}; i++) {
    vec4 drop = drops[i];
    float age = time - drop.z;
    vec2 delta = (screen - drop.xy) * aspect;
    float distance = length(delta);
    float front = distance - age * .29;
    float envelope = exp(-abs(front) * 34. - age * 1.24) * drop.w;
    slope += normalize(delta + vec2(.0001)) * cos(front * 117.) * envelope;
  }
  vec2 water = uv + slope * .055;
  float fold = 12. * water.y + 1.4 * sin(water.x * 3.4 + water.y * 1.1) + .65 * cos(water.y * 10. + water.x * 5.4);
  float bands = .5 + .5 * cos(fold * 10. + water.x * 11.);
  float highlights = pow(bands, 12.);
  float basin = smoothstep(.14, .74, length((screen - vec2(.61, .52)) * vec2(.75, 1.)));
  float lit = 1. - smoothstep(.08, .71, length((screen - vec2(.69, .26)) * vec2(.83, 1.)));
  vec3 color = mix(vec3(.038, .075, .072), vec3(.18, .24, .19), (1. - basin) * .8);
  color += (vec3(.55, .39, .15) * lit + vec3(.14, .25, .23) * (1. - lit)) * (highlights * .39 + bands * .09);
  color += vec3(.42, .34, .19) * pow(max(0., dot(slope, vec2(.56, -.83))), 1.25) * .53;
  color *= .65 + .37 * smoothstep(.0, .45, screen.y) + lit * .12;
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  gl_FragColor = vec4(color + (grain - .5) * .017, 1.);
}`;

function createWater(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return;
  function compile(kind: number, source: string) {
    const shader = gl!.createShader(kind);
    if (!shader) return null;
    gl!.shaderSource(shader, source);
    gl!.compileShader(shader);
    if (gl!.getShaderParameter(shader, gl!.COMPILE_STATUS)) return shader;
    gl!.deleteShader(shader);
    return null;
  }
  const program = gl.createProgram();
  const vertex = compile(gl.VERTEX_SHADER, VERTEX);
  const fragment = compile(gl.FRAGMENT_SHADER, FRAGMENT);
  if (!program || !vertex || !fragment) {
    if (program) gl.deleteProgram(program);
    if (vertex) gl.deleteShader(vertex);
    if (fragment) gl.deleteShader(fragment);
    return;
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  const buffer = gl.createBuffer();
  if (!buffer || !gl.getProgramParameter(program, gl.LINK_STATUS)) {
    if (buffer) gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
    return;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, 'corner');
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
  const size = gl.getUniformLocation(program, 'resolution');
  const time = gl.getUniformLocation(program, 'time');
  const waves = gl.getUniformLocation(program, 'drops[0]');
  return {
    draw(seconds: number, state: Float32Array) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(size, canvas.width, canvas.height);
      gl.uniform1f(time, seconds);
      gl.uniform4fv(waves, state);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    release() { gl.deleteBuffer(buffer); gl.deleteProgram(program); },
  };
}

function RippleWater() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const renderer = createWater(canvas);
    if (!renderer) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const drops = new Float32Array(DROP_COUNT * 4);
    const start = performance.now();
    let next = 0;
    let frame = 0;
    let last = -5000;
    let x = -1;
    let y = -1;
    function render(now: number) {
      frame = 0;
      renderer?.draw((now - start) / 1000, drops);
      canvas?.setAttribute('data-rendered', 'true');
      if (!reduced.matches && now - last < 1650 && !document.hidden) frame = requestAnimationFrame(render);
    }
    function size() {
      if (!canvas) return;
      const scale = Math.min(1.35, devicePixelRatio, 1040 / Math.max(1, canvas.clientWidth, canvas.clientHeight));
      canvas.width = Math.max(1, Math.floor(canvas.clientWidth * scale));
      canvas.height = Math.max(1, Math.floor(canvas.clientHeight * scale));
      if (!frame) frame = requestAnimationFrame(render);
    }
    function disturb(event: PointerEvent) {
      if (reduced.matches || !canvas || (event.pointerType === 'touch' && !event.buttons && event.type !== 'pointerdown')) return;
      const now = performance.now();
      const box = canvas.getBoundingClientRect();
      const px = event.clientX - box.left;
      const py = event.clientY - box.top;
      const distance = Math.hypot(px - x, py - y);
      const press = event.type === 'pointerdown';
      if (!press && (now - last < 43 || distance < 13)) return;
      x = px; y = py; last = now;
      drops.set([px / box.width, 1 - py / box.height, (now - start) / 1000, press ? .88 : Math.min(.59, .22 + distance / 300)], next * 4);
      next = (next + 1) % DROP_COUNT;
      if (!frame) frame = requestAnimationFrame(render);
    }
    function preferenceChanged() {
      if (reduced.matches) drops.fill(0);
      if (!frame) frame = requestAnimationFrame(render);
    }
    const observer = new ResizeObserver(size);
    observer.observe(canvas);
    reduced.addEventListener('change', preferenceChanged);
    canvas.addEventListener('pointermove', disturb);
    canvas.addEventListener('pointerdown', disturb);
    size();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      reduced.removeEventListener('change', preferenceChanged);
      canvas.removeEventListener('pointermove', disturb);
      canvas.removeEventListener('pointerdown', disturb);
      renderer.release();
    };
  }, []);
  return <canvas className="welcome-water" ref={ref} aria-hidden="true" />;
}

const PROFILE = 'algopulse_local_profile_v1';

export function WelcomeWorkspace() {
  const [name, setName] = useState(() => {
    try { return localStorage.getItem(PROFILE) ?? ''; } catch { return ''; }
  });
  return (
    <main className="welcome-workspace">
      <section className="welcome-entry">
        <header className="welcome-brand"><span><Activity size={20} /></span><strong>AlgoPulse</strong></header>
        <div className="welcome-content">
          <h1>进入工作台</h1>
          <p>写下代码，沿着执行轨迹看清每一步。</p>
          <form onSubmit={(event) => {
            event.preventDefault();
            try { localStorage.setItem(PROFILE, name.trim()); } catch { /* Entry also works without storage. */ }
            window.location.assign('?workspace=canvas');
          }}>
            <label>本机昵称 <span>可选</span><input value={name} onChange={(event) => setName(event.target.value)}
              maxLength={32} autoComplete="nickname" placeholder="怎么称呼你" /></label>
            <button type="submit">进入画布 <ArrowRight size={17} /></button>
          </form>
        </div>
        <a className="welcome-classic" href={window.location.pathname}>打开经典工作台 <ArrowDownRight size={14} /></a>
      </section>
      <div className="welcome-water-field">
        <RippleWater />
        <span className="welcome-water-hint">轻触水面</span>
      </div>
    </main>
  );
}
