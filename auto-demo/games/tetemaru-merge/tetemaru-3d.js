import * as T from '../../three.module.js';
import { GLTFLoader } from '../../GLTFLoader.js';

const modelCache = new Map();

function normalizeBaseHref(assetBaseUrl) {
  const raw = String(assetBaseUrl || new URL('../../', import.meta.url).href);
  const withSlash = raw.endsWith('/') ? raw : `${raw}/`;
  return new URL(withSlash, import.meta.url).href;
}

async function loadContactLight(binUrl) {
  const response = await fetch(binUrl);
  if (!response.ok) throw new Error('ぬいぐるみの陰影を読み込めません');
  const bytes = await response.arrayBuffer();
  const count = new Uint32Array(bytes, 0, 1)[0];
  const header = new Uint32Array(bytes, 4, count * 4);
  let offset = 4 + header.byteLength;
  const shadows = new Map();
  for (let i = 0; i < header.length; i += 4) {
    const n = header[i + 2];
    const values = new Uint8Array(bytes, offset, n);
    const colors = new Uint8Array(n * 3);
    values.forEach((value, j) => colors.fill(value, j * 3, j * 3 + 3));
    shadows.set(`${header[i]}/${header[i + 1]}`, {
      colors: new T.BufferAttribute(colors, 3, true),
      paw: Boolean(header[i + 3]),
    });
    offset += n;
  }
  return shadows;
}

function loadTemplateModel(baseHref) {
  if (!modelCache.has(baseHref)) {
    const glbUrl = new URL('./pink-pal.glb', baseHref).href;
    const binUrl = new URL('./pink-light.bin', baseHref).href;
    const promise = Promise.all([new GLTFLoader().loadAsync(glbUrl), loadContactLight(binUrl)])
      .then(([{ scene, parser }, shadows]) => {
        scene.updateMatrixWorld(true);
        const bounds = new T.Box3();
        scene.traverse(part => {
          if (!part.isMesh) return;
          const box = new T.Box3().setFromBufferAttribute(part.geometry.attributes.position);
          bounds.union(box.applyMatrix4(part.matrixWorld));
          part.castShadow = part.receiveShadow = true;
          const assoc = parser.associations.get(part);
          if (assoc) {
            const light = shadows.get(`${assoc.meshes}/${assoc.primitives}`);
            if (light?.colors.count === part.geometry.attributes.position.count) {
              part.geometry.setAttribute('color', light.colors);
              part.material.vertexColors = true;
              part.castShadow = !light.paw;
            }
          }
          const beadEye = part.material.name === 'Espresso';
          part.material.customProgramCacheKey = () => (beadEye ? 'bead-eye' : 'plush');
          part.material.onBeforeCompile = shader => {
            if (beadEye) {
              shader.fragmentShader = shader.fragmentShader.replace(
                '#include <opaque_fragment>',
                `
                vec3 keyHalfVector=normalize(normalize(vec3(-3.7,4.6,4.4))+vec3(0.,0.,1.));
                float keyFacing=max(dot(normal,keyHalfVector),0.0);
                float keyGloss=smoothstep(0.87,0.98,keyFacing);
                vec3 beadShade=diffuseColor.rgb*(0.72+0.65*max(normal.y,0.0));
                outgoingLight=mix(min(outgoingLight,beadShade),outgoingLight,keyGloss);
                outgoingLight+=vec3(0.18,0.16,0.14)*pow(keyFacing,42.0);
                #include <opaque_fragment>
              `
              );
            }
            shader.fragmentShader = shader.fragmentShader.replace(
              '#include <tonemapping_fragment>',
              `
              #include <tonemapping_fragment>
              float luminance=dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));
              vec3 graded=mix(vec3(luminance),gl_FragColor.rgb,1.18);
              gl_FragColor.rgb=.18*pow(max(graded,vec3(0.))/.18,vec3(1.075));
            `
            );
          };
        });
        const center = bounds.getCenter(new T.Vector3());
        const height = bounds.max.y - bounds.min.y;
        const model = new T.Group();
        model.add(scene);
        scene.position.sub(center);
        model.scale.setScalar(2 / height);
        return model;
      })
      .catch(err => {
        modelCache.delete(baseHref);
        throw err;
      });
    modelCache.set(baseHref, promise);
  }
  return modelCache.get(baseHref);
}

let sharedStudioTex = null;
function getStudioTexture() {
  if (sharedStudioTex) return sharedStudioTex;
  const width = 256;
  const height = 128;
  const data = new Uint16Array(width * height * 4);
  const windows = [
    [-0.64, 0.65, 0.72, 0.958, 6],
    [0.61, 0.48, 0.64, 0.965, 4],
    [0.43, 0.67, -0.78, 0.96, 4],
  ];
  const dir = new T.Vector3();
  const panels = windows.map(([x, y, z, edge, power]) => ({
    dir: new T.Vector3(x, y, z).normalize(),
    edge,
    power,
  }));
  for (let y = 0; y < height; y++) {
    const latitude = ((y + 0.5) / height - 0.5) * Math.PI;
    for (let x = 0; x < width; x++) {
      const longitude = ((x + 0.5) / width - 0.5) * 2 * Math.PI;
      dir.set(
        Math.cos(latitude) * Math.cos(longitude),
        Math.sin(latitude),
        Math.cos(latitude) * Math.sin(longitude)
      );
      let light = 0.12;
      for (const panel of panels) {
        light += panel.power * T.MathUtils.smoothstep(dir.dot(panel.dir), panel.edge, panel.edge + 0.009);
      }
      const i = (y * width + x) * 4;
      data.fill(T.DataUtils.toHalfFloat(light), i, i + 3);
      data[i + 3] = T.DataUtils.toHalfFloat(1);
    }
  }
  const texture = new T.DataTexture(data, width, height, T.RGBAFormat, T.HalfFloatType);
  texture.mapping = T.EquirectangularReflectionMapping;
  texture.needsUpdate = true;
  sharedStudioTex = texture;
  return texture;
}

function setupLights(scene) {
  scene.environment = getStudioTexture();
  function panel(x, y, z, power) {
    const lamp = new T.DirectionalLight(0xffffff, power);
    lamp.position.set(x, y, z);
    scene.add(lamp);
    return lamp;
  }
  const key = panel(-3.7, 4.6, 4.4, 2.3);
  key.castShadow = true;
  key.shadow.mapSize.set(512, 512);
  Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 1, far: 12 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.009;
  key.shadow.bias = -0.00025;
  panel(3.5, 2.9, 3, 1.12);
  panel(1.6, 3.5, -3.8, 1.65);
}

function poseModel(rig, wave, wink, blink, hug) {
  for (const { weights, targets } of rig) {
    if (targets.Wave !== undefined) weights[targets.Wave] = wave;
    if (targets.WaveArc !== undefined) weights[targets.WaveArc] = 4 * wave * (1 - wave);
    if (targets.Wink !== undefined) weights[targets.Wink] = wink;
    if (targets.Blink !== undefined) weights[targets.Blink] = blink;
    if (targets.Hug !== undefined) weights[targets.Hug] = hug;
  }
}

/**
 * Create an offscreen Three.js 3D Tetemaru sprite renderer that draws directly onto a 2D Canvas.
 * Supports 'idle', 'alert', 'bonk', and 'celebrate' modes plus `lookYaw` aim tracking,
 * falling back to friend-front.png.
 */
export function createTetemaruSprite(assetBaseUrl = new URL('../../', import.meta.url).href) {
  const baseHref = normalizeBaseHref(assetBaseUrl);
  const fallbackImg = new Image();
  let fallbackReady = false;
  fallbackImg.onload = () => {
    fallbackReady = true;
  };
  fallbackImg.src = new URL('./friend-front.png', baseHref).href;

  let disposed = false;
  let ready = false;
  let renderer = null;
  let scene = null;
  let camera = null;
  let pivot = null;
  let mesh = null;
  const rig = [];

  const CANVAS_SIZE = 240;

  loadTemplateModel(baseHref)
    .then(template => {
      if (disposed) return;
      renderer = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
      renderer.toneMapping = T.AgXToneMapping;
      renderer.toneMappingExposure = 1.25;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = T.PCFSoftShadowMap;
      renderer.setPixelRatio(1);
      renderer.setSize(CANVAS_SIZE, CANVAS_SIZE, false);
      renderer.setClearColor(0x000000, 0);

      scene = new T.Scene();
      camera = new T.OrthographicCamera(-1.35, 1.35, 1.35, -1.35, 0.1, 10);
      camera.position.z = 4;
      setupLights(scene);

      pivot = new T.Group();
      scene.add(pivot);
      mesh = new T.Group();
      pivot.add(mesh);

      const model = template.clone(true);
      mesh.add(model);
      model.traverse(part => {
        if (part.morphTargetInfluences) {
          rig.push({ weights: part.morphTargetInfluences, targets: part.morphTargetDictionary });
        }
      });

      ready = true;
    })
    .catch(err => {
      console.warn('3Dててまるの読み込みに失敗したため2D画像を使用します:', err);
    });

  function computePose(state = {}) {
    const {
      mode = 'idle',
      time = 0,
      winkTimer = 0,
      lookYaw = 0,
      reducedMotion = false,
    } = state;

    const blinkCycle = time % 4.2;
    const naturalBlink = blinkCycle > 4.02 ? Math.sin(((blinkCycle - 4.02) / 0.18) * Math.PI) : 0;
    const clampedLook = T.MathUtils.clamp(Number.isFinite(lookYaw) ? lookYaw : 0, -0.55, 0.55);

    let yaw = 0;
    let pitch = 0;
    let roll = 0;
    let wave = 0;
    let wink = winkTimer > 0 ? Math.min(1, winkTimer * 4) : 0;
    let blink = naturalBlink;
    let hug = 0;
    let sy = 1;
    let sx = 1;
    let liftY = 0;

    if (mode === 'idle') {
      yaw = (reducedMotion ? 0.04 : 0.08 * Math.sin(time * 1.8)) + clampedLook;
      wave = reducedMotion ? 0.25 : 0.42 + 0.4 * Math.sin(time * 3.8);
      sy = 1 - (reducedMotion ? 0 : 0.025 * (0.5 + 0.5 * Math.sin(time * 3.0)));
      sx = 1 / Math.sqrt(sy);
    } else if (mode === 'alert') {
      const quickBlinkCycle = time % 1.45;
      const nervousBlink = quickBlinkCycle > 1.24 ? Math.sin(((quickBlinkCycle - 1.24) / 0.21) * Math.PI) : 0;
      yaw = (reducedMotion ? 0.06 : 0.14 * Math.sin(time * 4.8)) + clampedLook * 0.7;
      pitch = -0.05;
      roll = reducedMotion ? 0 : 0.085 * Math.sin(time * 10.5);
      blink = Math.max(naturalBlink, nervousBlink * 0.9);
      hug = 0.28 + (reducedMotion ? 0 : 0.14 * (0.5 + 0.5 * Math.sin(time * 7.0)));
      wave = reducedMotion ? 0.15 : 0.18 + 0.16 * Math.sin(time * 8.5);
      sy = 0.97 - (reducedMotion ? 0 : 0.03 * Math.abs(Math.sin(time * 7.5)));
      sx = 1 / Math.sqrt(sy);
      liftY = reducedMotion ? 0 : 0.025 * Math.abs(Math.sin(time * 7.5));
    } else if (mode === 'bonk') {
      yaw = 0.2;
      pitch = -0.22;
      roll = reducedMotion ? 0 : 0.15 * Math.sin(time * 26);
      blink = 0.92;
      hug = 0.78;
      sy = 0.91;
      sx = 1.07;
    } else if (mode === 'celebrate') {
      yaw = (reducedMotion ? 0 : 0.2 * Math.sin(time * 4.5)) + clampedLook * 0.35;
      wave = 0.55 + 0.42 * Math.sin(time * 8);
      wink = 0.85;
      liftY = reducedMotion ? 0 : Math.abs(Math.sin(time * 6)) * 0.12;
    }

    return { yaw, pitch, roll, wave, wink, blink, hug, sx, sy, liftY, lookYaw: clampedLook };
  }

  return {
    isReady() {
      return ready;
    },
    drawTo(ctx, centerX, footY, sizePx, state = {}) {
      if (disposed) return;

      if (ready && renderer && scene && camera && pivot && mesh) {
        const p = computePose(state);
        pivot.scale.set(p.sx, p.sy, p.sx);
        pivot.position.set(0, p.liftY - (1 - p.sy) * 0.95 - 0.12, 0);
        pivot.rotation.set(p.pitch, p.yaw, p.roll, 'YXZ');
        poseModel(rig, p.wave, p.wink, p.blink, p.hug);
        renderer.render(scene, camera);

        const drawSize = sizePx;
        const dx = centerX - drawSize * 0.5;
        const dy = footY - drawSize * 0.88;
        ctx.drawImage(renderer.domElement, dx, dy, drawSize, drawSize);
        return;
      }

      if (fallbackReady) {
        const p = computePose(state);
        ctx.save();
        ctx.translate(centerX + p.lookYaw * 6, footY - sizePx * 0.42 - p.liftY * 22);
        ctx.rotate(-p.roll + p.lookYaw * 0.12);
        ctx.scale(p.sx, p.sy);
        ctx.drawImage(fallbackImg, -sizePx * 0.36, -sizePx * 0.44, sizePx * 0.72, sizePx * 0.88);
        ctx.restore();
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      ready = false;
      if (renderer) {
        renderer.dispose();
        renderer.forceContextLoss();
        renderer = null;
      }
      scene = null;
      camera = null;
      pivot = null;
      mesh = null;
      rig.length = 0;
    },
  };
}
