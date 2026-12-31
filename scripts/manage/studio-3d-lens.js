// studio-3d-lens.js: the camera's own touches on the usual 3D picture: depth of field, motion blur and film grain, in one
// pass over the finished light and its depth. Ultra does the same in its own shader (LENS in studio-3d-rays.js).

import * as T from '../../vendor/three/three.min.js?v=191';

const FRAG = `
uniform sampler2D map; uniform sampler2D deep; uniform vec2 size; uniform vec2 range; uniform mat4 back; uniform mat4 was; uniform vec4 how; uniform float time; varying vec2 at;      // how: depth of field, what's sharp, motion, grain
float far(vec2 uv) { float d = texture2D(deep, uv).r; return range.x * range.y / max(1e-4, range.y - d * (range.y - range.x)); }
float blur(float d) { return min(size.y * 0.016, size.y * 0.022 * how.x * max(0.0, abs(d - how.y) / max(d, 0.1) - 0.05)); }
float dice(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec3 c = min(texture2D(map, at).rgb, vec3(40.0)); float d0 = far(at); float r0 = blur(d0); vec2 went = vec2(0.0);
  if (how.z > 0.0) { vec4 p = back * vec4(at * 2.0 - 1.0, texture2D(deep, at).r * 2.0 - 1.0, 1.0); vec4 q = was * vec4(p.xyz / p.w, 1.0); if (q.w > 0.0) { went = (at - (q.xy / q.w * 0.5 + 0.5)) * how.z; float l = length(went); if (l > 0.045) went *= 0.045 / l; if (l * size.y < 0.75) went = vec2(0.0); } }
  float most = how.x > 0.0 ? size.y * 0.016 : 0.0;
  if (most > 0.0 || dot(went, went) > 0.0) {
    float turn = (dice(gl_FragCoord.xy) - 0.5) * 0.35; vec3 sum = c; float n = 1.0; float slip = dice(gl_FragCoord.xy + 31.7);
    for (int i = 0; i < 44; i++) {
      float f = (float(i) + 0.5) / 44.0; float r = sqrt(f) * most; float a = float(i) * 2.3999632 + turn; vec2 uv = at + vec2(cos(a), sin(a)) * r / size + went * (fract(float(i) * 0.618034 + slip) - 0.5); if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
      vec3 s = min(texture2D(map, uv).rgb, vec3(12.0)); float w = 1.0; if (most > 0.0) { float d = far(uv); float b = blur(d); if (d > d0) b = min(b, r0 * 2.0); w = smoothstep(r - 1.0, r + 1.0, b + 0.5); } sum += mix(sum / n, s, w); n += 1.0;
    }
    c = sum / n;
  }
  if (how.w > 0.0) { float g = fract(sin(dot(gl_FragCoord.xy + time, vec2(12.9898, 78.233))) * 43758.5453) - 0.5; c *= 1.0 + g * how.w * 0.55; }
  gl_FragColor = vec4(c, 1.0);
}`;

// A pass for three.js's EffectComposer. see(what to do, time since the last picture) comes before each picture
export function lensPass(cam) {
  const uniforms = { map: { value: null }, deep: { value: null }, size: { value: new T.Vector2(1, 1) }, range: { value: new T.Vector2() }, back: { value: new T.Matrix4() }, was: { value: new T.Matrix4() }, how: { value: new T.Vector4() }, time: { value: 0 } };
  const paint = new T.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, toneMapped: false, vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG });
  const sheet = new T.Mesh(new T.PlaneGeometry(2, 2), paint); sheet.frustumCulled = false; const scene = new T.Scene(); scene.add(sheet); const front = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1); const now = new T.Matrix4(); let begun = false; let amount = 0; let n = 0;
  return {
    enabled: true, needsSwap: true, clear: false, renderToScreen: false, setSize() {}, dispose() { paint.dispose(); sheet.geometry.dispose(); },
    // The blur is as long as the way moved in a 48th of a second, whatever the frame rate
    see(l, dt) { uniforms.how.value.set(l.dof, l.focus, 0, l.grain); amount = l.motion * Math.min(2, 0.0208 / Math.max(0.004, dt)); },
    render(gl, write, read) {
      now.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); uniforms.map.value = read.texture; uniforms.deep.value = read.depthTexture; uniforms.size.value.set(read.width, read.height); uniforms.range.value.set(cam.near, cam.far); uniforms.back.value.copy(now).invert(); if (!begun) uniforms.was.value.copy(now); begun = true; uniforms.how.value.z = amount; uniforms.time.value = (n = (n + 1) % 997) * 7.31;
      gl.setRenderTarget(this.renderToScreen ? null : write); gl.render(scene, front); uniforms.was.value.copy(now);
    },
  };
}
