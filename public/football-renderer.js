import * as THREE from './three.module.min.js';

const FIELD_WIDTH = 68;
const FIELD_LENGTH = 104;
const GOAL_WIDTH = 13;
const GOAL_HEIGHT = 3.9;
const TRAIL_LIMIT = 80;
const HALF_WIDTH = FIELD_WIDTH / 2;
const HALF_LENGTH = FIELD_LENGTH / 2;

const vertex = (x, y, z) => new THREE.Vector3(x, y, z);
const standard = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.84, ...extra });
const interpolate = THREE.MathUtils.lerp;
const between = THREE.MathUtils.clamp;

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function mesh(geometry, material, parent, x = 0, y = 0, z = 0) {
  const item = new THREE.Mesh(geometry, material);
  item.position.set(x, y, z);
  parent.add(item);
  return item;
}

function cube(parent, material, x, y, z, width, height, depth) {
  return mesh(new THREE.BoxGeometry(width, height, depth), material, parent, x, y, z);
}

function flatCircle(parent, material, radius, y, segments = 32) {
  const item = mesh(new THREE.CircleGeometry(radius, segments), material, parent, 0, y, 0);
  item.rotation.x = -Math.PI / 2;
  return item;
}

function textureFromCanvas(width, height, paint) {
  const surface = document.createElement('canvas');
  surface.width = width;
  surface.height = height;
  paint(surface.getContext('2d'));
  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function pitchTexture(color) {
  const width = 1088;
  const height = 1664;
  return textureFromCanvas(width, height, ctx => {
    ctx.scale(width / FIELD_WIDTH, height / FIELD_LENGTH);
    const grass = new THREE.Color(color);
    const random = seededRandom(77);
    const strip = FIELD_LENGTH / 12;
    for (let row = 0; row < 12; row++) {
      ctx.fillStyle = grass.clone().multiplyScalar(row % 2 ? 0.97 : 1.18).getStyle();
      ctx.fillRect(0, row * strip, FIELD_WIDTH, strip + 0.1);
    }
    for (let grain = 0; grain < 39000; grain++) {
      ctx.fillStyle = random() > 0.45 ? 'rgba(239,255,186,.10)' : 'rgba(3,27,30,.19)';
      ctx.fillRect(random() * FIELD_WIDTH, random() * FIELD_LENGTH, random() * 0.13 + 0.03, 0.09);
    }

    const midfield = FIELD_LENGTH / 2;
    ctx.strokeStyle = 'rgba(241,252,232,.90)';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = 0.2;
    ctx.strokeRect(0.28, 0.28, FIELD_WIDTH - 0.56, FIELD_LENGTH - 0.56);
    ctx.beginPath();
    ctx.moveTo(0, midfield);
    ctx.lineTo(FIELD_WIDTH, midfield);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(HALF_WIDTH, midfield, 9.15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(HALF_WIDTH, midfield, 0.25, 0, Math.PI * 2);
    ctx.fill();

    for (const end of [0, FIELD_LENGTH]) {
      const direction = end === 0 ? 1 : -1;
      const mark = end + direction * 11;
      ctx.strokeRect(HALF_WIDTH - 20.16, end, 40.32, 16.5 * direction);
      ctx.strokeRect(HALF_WIDTH - 9.16, end, 18.32, 5.5 * direction);
      ctx.beginPath();
      ctx.arc(HALF_WIDTH, mark, 0.23, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      const start = Math.asin(5.5 / 9.15);
      ctx.arc(HALF_WIDTH, mark, 9.15, direction > 0 ? start : Math.PI + start,
        direction > 0 ? Math.PI - start : 2 * Math.PI - start);
      ctx.stroke();
    }

    for (const [x, y, angle] of [[0, 0, 0], [FIELD_WIDTH, 0, Math.PI / 2],
      [FIELD_WIDTH, FIELD_LENGTH, Math.PI], [0, FIELD_LENGTH, Math.PI * 1.5]]) {
      ctx.beginPath();
      ctx.arc(x, y, 1.02, angle, angle + Math.PI / 2);
      ctx.stroke();
    }
  });
}

function createPitch(scene, renderer, color, accent) {
  const field = pitchTexture(color);
  field.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const underlay = cube(scene, standard(new THREE.Color(color).multiplyScalar(0.79)),
    0, -0.27, 0, FIELD_WIDTH + 10, 0.5, FIELD_LENGTH + 10);
  underlay.receiveShadow = true;
  const pitch = mesh(new THREE.PlaneGeometry(FIELD_WIDTH, FIELD_LENGTH), standard('#ffffff', { map: field }), scene);
  pitch.rotation.x = -Math.PI / 2;
  pitch.receiveShadow = true;

  const runoff = standard('#263044', { roughness: 0.71 });
  cube(scene, runoff, 0, -0.57, 0, FIELD_WIDTH + 25, 0.5, FIELD_LENGTH + 23);
  const metal = standard('#aab5c4', { metalness: 0.42 });
  const flag = standard(accent, { emissive: accent, emissiveIntensity: 0.26, side: THREE.DoubleSide });
  const flagGeometry = new THREE.BufferGeometry();
  flagGeometry.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1.08, -0.18, 0.18, 0, -0.58, 0], 3));
  flagGeometry.computeVertexNormals();
  for (const xSign of [-1, 1]) {
    for (const end of [-1, 1]) {
      const x = xSign * HALF_WIDTH;
      const z = end * HALF_LENGTH;
      mesh(new THREE.CylinderGeometry(0.075, 0.075, 2.35, 8), metal, scene, x, 1.15, z);
      const cloth = mesh(flagGeometry, flag, scene, x, 2.34, z);
      cloth.rotation.y = xSign * Math.PI / 5;
    }
  }
}

function addGoal(scene, direction) {
  const z = direction * HALF_LENGTH;
  const back = z + direction * 4.05;
  const topBack = z + direction * 2.82;
  const half = GOAL_WIDTH / 2;
  const frame = standard('#e4eff4', { metalness: 0.28, roughness: 0.46 });
  const post = new THREE.CylinderGeometry(0.105, 0.105, GOAL_HEIGHT, 12);
  const crossbar = mesh(new THREE.CylinderGeometry(0.105, 0.105, GOAL_WIDTH + 0.19, 12), frame, scene, 0, GOAL_HEIGHT, z);
  crossbar.rotation.z = Math.PI / 2;
  for (const side of [-1, 1]) mesh(post, frame, scene, side * half, GOAL_HEIGHT / 2, z);

  const strands = [];
  function segment(a, b) { strands.push(...a, ...b); }
  for (let column = 0; column <= 24; column++) {
    const x = interpolate(-half, half, column / 24);
    segment([x, GOAL_HEIGHT, z], [x, GOAL_HEIGHT, topBack]);
    segment([x, GOAL_HEIGHT, topBack], [x, 0.06, back]);
  }
  for (let row = 0; row <= 9; row++) {
    const fraction = row / 9;
    const y = interpolate(0.06, GOAL_HEIGHT, fraction);
    const zAtY = interpolate(back, topBack, fraction);
    segment([-half, y, zAtY], [half, y, zAtY]);
    for (const side of [-1, 1]) segment([side * half, y, z], [side * half, y, zAtY]);
  }
  for (let slice = 1; slice <= 6; slice++) {
    const progress = slice / 6;
    const zTop = interpolate(z, topBack, progress);
    const zBottom = interpolate(z, back, progress);
    segment([-half, GOAL_HEIGHT, zTop], [half, GOAL_HEIGHT, zTop]);
    for (const side of [-1, 1]) segment([side * half, GOAL_HEIGHT, zTop], [side * half, 0.07, zBottom]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(strands, 3));
  scene.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: '#ecf4fa', transparent: true, opacity: 0.4 })));
}

function addStadium(scene, accent) {
  const random = seededRandom(829);
  const stone = standard('#262339');
  const riser = standard('#39354b');
  const land = standard('#1a2031');
  const trim = standard('#171b30', { metalness: 0.4 });
  const stripe = standard(accent, { emissive: accent, emissiveIntensity: 0.85 });
  const amber = standard('#f2ba8d', { emissive: '#e5ab73', emissiveIntensity: 0.58 });
  const crowdShades = ['#957991', '#d7a49a', '#c1b2d4', '#697f92', '#ddbd84', '#4e4e63', accent];
  const crowd = [];
  const pieces = new Map();
  function addStadiumBox(material, x, y, z, width, height, depth) {
    if (!pieces.has(material)) pieces.set(material, []);
    pieces.get(material).push({ x, y, z, width, height, depth });
  }
  addStadiumBox(land, 0, -1.05, 0, 232, 0.8, 250);

  for (const acrossX of [true, false]) {
    const lineSpan = acrossX ? FIELD_LENGTH + 10 : FIELD_WIDTH + 9;
    const innerEdge = (acrossX ? HALF_WIDTH : HALF_LENGTH) + 5.4;
    for (const direction of [-1, 1]) {
      function element(material, along, y, outward, span, height, depth) {
        if (acrossX) addStadiumBox(material, direction * outward, y, along, depth, height, span);
        else addStadiumBox(material, along, y, direction * outward, span, height, depth);
      }
      for (let row = 0; row < 8; row++) {
        const outward = innerEdge + 2.0 + row * 2.15;
        const y = 0.5 + row * 0.86;
        element(row % 2 ? stone : riser, 0, y - 0.41, outward, lineSpan, 1.04, 2.28);
        for (let along = -lineSpan / 2 + 1; along < lineSpan / 2 - 0.5; along += 1.34) {
          if (Math.abs(along % 21) < 1.24 || random() < 0.16) continue;
          const lateral = (random() - 0.5) * 0.26;
          const height = 0.37 + random() * 0.52;
          const color = crowdShades[Math.floor(random() * crowdShades.length)];
          crowd.push({ x: acrossX ? direction * outward : along + lateral, y: y + height * 0.51,
            z: acrossX ? along + lateral : direction * outward, height, color });
        }
      }
      const edge = innerEdge + 20.3;
      element(trim, 0, 8.32, edge, lineSpan + 1.4, 3.3, 2.65);
      element(amber, 0, 8.48, edge - 1.31, lineSpan, 0.13, 0.12);
      element(trim, 0, 2.02, innerEdge + 0.18, lineSpan, 1.0, 0.75);
      element(stripe, 0, 2.28, innerEdge - 0.23, lineSpan, 0.095, 0.08);
      for (let part = -lineSpan * 0.5 + 1.75; part <= lineSpan * 0.5 - 1.75; part += 6.7) {
        element(trim, part, 0.65, innerEdge - 2.0, 6.3, 0.91, 0.34);
        element(Math.round(part) % 3 === 0 ? amber : stripe, part, 0.73, innerEdge - 2.18, 5.62, 0.17, 0.06);
      }
    }
  }

  const people = new THREE.InstancedMesh(new THREE.BoxGeometry(0.59, 1, 0.52), standard('#ffffff'), crowd.length);
  const dummy = new THREE.Object3D();
  crowd.forEach((person, index) => {
    dummy.position.set(person.x, person.y, person.z);
    dummy.scale.setScalar(1);
    dummy.scale.y = person.height;
    dummy.rotation.y = random() * Math.PI;
    dummy.updateMatrix();
    people.setMatrixAt(index, dummy.matrix);
    people.setColorAt(index, new THREE.Color(person.color));
  });
  scene.add(people);

  const lampMaterial = new THREE.MeshBasicMaterial({ color: '#fff1d4' });
  const glow = textureFromCanvas(64, 64, ctx => {
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,246,223,.55)');
    gradient.addColorStop(0.26, 'rgba(255,212,155,.24)');
    gradient.addColorStop(1, 'rgba(255,196,141,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  });
  for (const xSign of [-1, 1]) {
    for (const zSign of [-1, 1]) {
      const x = xSign * (HALF_WIDTH + 13);
      const z = zSign * (HALF_LENGTH + 12);
      addStadiumBox(trim, x, 11, z, 0.7, 22, 0.7);
      addStadiumBox(riser, x, 20.85, z, 6.1, 2.7, 0.78);
      for (const row of [20.3, 21.36]) {
        for (let i = -2; i <= 2; i++) addStadiumBox(lampMaterial, x + i * 1.03, row, z - zSign * 0.43, 0.86, 0.62, 0.15);
      }
      const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.7 }));
      flare.scale.set(12.8, 7.4, 1);
      flare.position.set(x, 20.9, z - zSign * 0.55);
      scene.add(flare);
    }
  }
  const block = new THREE.BoxGeometry(1, 1, 1);
  dummy.rotation.set(0, 0, 0);
  for (const [material, boxes] of pieces) {
    const batch = new THREE.InstancedMesh(block, material, boxes.length);
    boxes.forEach((box, index) => {
      dummy.position.set(box.x, box.y, box.z);
      dummy.scale.set(box.width, box.height, box.depth);
      dummy.updateMatrix();
      batch.setMatrixAt(index, dummy.matrix);
    });
    scene.add(batch);
  }
}

function addLighting(scene) {
  scene.background = new THREE.Color('#201b34');
  scene.fog = new THREE.Fog('#201b34', 108, 220);
  scene.add(new THREE.HemisphereLight('#e4e7ff', '#385257', 2.02));
  const closer = new THREE.DirectionalLight('#ffe5ca', 2.3);
  closer.position.set(-48, 85, 16);
  closer.castShadow = true;
  const shadowCamera = closer.shadow.camera;
  Object.assign(shadowCamera, { left: -74, right: 74, top: 75, bottom: -75, near: 1, far: 190 });
  closer.shadow.mapSize.set(2048, 2048);
  closer.shadow.bias = -0.00065;
  closer.shadow.normalBias = 0.08;
  scene.add(closer);
  const fill = new THREE.DirectionalLight('#a8b9fd', 0.66);
  fill.position.set(36, 24, -73);
  scene.add(fill);
}

function addSky(scene) {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      horizon: { value: new THREE.Color('#4c3a56') },
      zenith: { value: new THREE.Color('#18213b') },
      twilight: { value: new THREE.Color('#aa6675') },
    },
    vertexShader: `varying vec3 skyDirection;
      void main(){
        skyDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `varying vec3 skyDirection;
      uniform vec3 horizon;
      uniform vec3 zenith;
      uniform vec3 twilight;
      void main(){
        vec3 ray = normalize(skyDirection);
        float raise = smoothstep(-0.06, 0.47, ray.y);
        float sunset = max(dot(normalize(vec3(-0.74, 0.02, -0.65)), ray), 0.0);
        float warmth = pow(sunset, 4.0) * exp(-7.0 * abs(ray.y)) * 0.45;
        gl_FragColor = vec4(mix(mix(horizon, zenith, raise), twilight, warmth), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = mesh(new THREE.SphereGeometry(230, 24, 14), material, scene);
  sky.frustumCulled = false;
  sky.renderOrder = -100;
  return sky;
}

function playerGeometries() {
  return {
    torso: new THREE.CylinderGeometry(0.48, 0.33, 0.76, 8),
    trim: new THREE.CylinderGeometry(0.32, 0.29, 0.09, 8),
    shorts: new THREE.CylinderGeometry(0.35, 0.36, 0.31, 8),
    head: new THREE.SphereGeometry(0.265, 12, 8),
    hair: new THREE.SphereGeometry(0.26, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.47),
    thigh: new THREE.CylinderGeometry(0.138, 0.112, 0.54, 7),
    shin: new THREE.CylinderGeometry(0.104, 0.088, 0.48, 7),
    arm: new THREE.CylinderGeometry(0.104, 0.092, 0.45, 7),
    sleeve: new THREE.CylinderGeometry(0.147, 0.133, 0.29, 7),
    boot: new THREE.BoxGeometry(0.19, 0.15, 0.36),
    ring: new THREE.RingGeometry(0.75, 0.87, 36),
    marker: new THREE.OctahedronGeometry(0.22),
  };
}

function addPlayer(scene, geoms, player, color, accent, ordinal) {
  const root = new THREE.Group();
  const model = new THREE.Group();
  scene.add(root);
  root.add(model);
  const faceColors = ['#d49a74', '#9a644d', '#6f4738', '#e9b696', '#b07f61'];
  const skin = standard(faceColors[ordinal % faceColors.length]);
  const hair = standard(['#241c26', '#362327', '#181e24', '#46344a'][ordinal % 4]);
  const shirt = standard(player.role === 'keeper' ? new THREE.Color(color).lerp(new THREE.Color('#f4dd82'), 0.62) : color);
  const shorts = standard(player.side === 'home' ? '#353453' : '#e5e4e8');
  const socks = standard(new THREE.Color(color).lerp(new THREE.Color('#f8f1df'), 0.37));
  const boots = standard('#233024');
  const highlight = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.95, depthWrite: false });
  const ring = mesh(geoms.ring, highlight, root, 0, 0.044, 0);
  ring.rotation.x = -Math.PI / 2;
  const marker = mesh(geoms.marker, highlight, root, 0, 3.0, 0);
  marker.scale.set(0.82, 1.28, 0.82);

  function part(geometry, material, parent, x, y, z) {
    const piece = mesh(geometry, material, parent, x, y, z);
    piece.castShadow = true;
    return piece;
  }

  part(geoms.torso, shirt, model, 0, 1.66, 0).scale.z = 0.70;
  part(geoms.trim, socks, model, 0, 1.3, 0).scale.z = 0.78;
  part(geoms.shorts, shorts, model, 0, 1.20, 0).scale.z = 0.72;
  part(geoms.head, skin, model, 0, 2.22, 0.09).scale.z = 0.93;
  part(geoms.hair, hair, model, 0, 2.27, 0.078).scale.z = 0.94;

  const limbs = [];
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.195, 0.99, 0);
    model.add(leg);
    part(geoms.thigh, skin, leg, 0, -0.22, 0);
    part(geoms.shin, socks, leg, 0, -0.69, 0);
    part(geoms.boot, boots, leg, 0, -0.91, 0.10);

    const arm = new THREE.Group();
    arm.position.set(side * 0.48, 1.87, 0);
    arm.rotation.z = side * 0.17;
    model.add(arm);
    part(geoms.sleeve, shirt, arm, 0, -0.11, 0);
    part(geoms.arm, skin, arm, 0, -0.37, 0.025);
    limbs.push({ leg, arm, side });
  }
  return { root, model, marker, ring, limbs, stride: 0 };
}

function updatePlayer(actor, player, dt, elapsed) {
  const pace = between(Math.abs(player.speed || 0) / 7, 0, 1);
  actor.stride += dt * (3.2 + pace * 10.5);
  const stride = Math.sin(actor.stride) * pace;
  actor.root.position.set(player.x, player.z || 0, -player.y);
  actor.root.rotation.y = (player.facing || 0) + Math.PI / 2;
  actor.model.position.y = Math.abs(stride) * 0.1;
  actor.model.rotation.x = pace * 0.14;
  for (const { arm, leg, side } of actor.limbs) {
    arm.rotation.x = -side * stride * 0.5;
    leg.rotation.x = side * stride * 0.61;
  }
  actor.ring.visible = actor.marker.visible = Boolean(player.selected);
  actor.marker.position.y = 2.91 + Math.sin(elapsed * 5) * 0.13;
  actor.marker.rotation.y = elapsed * 2.4;
}

function setBall(scene, accent) {
  const ball = new THREE.Group();
  scene.add(ball);
  const texture = textureFromCanvas(512, 256, ctx => {
    ctx.fillStyle = '#f2efe1';
    ctx.fillRect(0, 0, 512, 256);
    for (const [x, y, radius] of [[64, 70, 33], [176, 102, 35], [280, 69, 31], [407, 77, 35], [37, 183, 31], [124, 216, 30], [234, 181, 34], [340, 193, 36], [460, 164, 35]]) {
      ctx.beginPath();
      for (let side = 0; side < 5; side++) {
        const angle = side * Math.PI * 2 / 5 - 0.53;
        const dx = x + radius * Math.cos(angle);
        const dy = y + radius * Math.sin(angle);
        if (side === 0) ctx.moveTo(dx, dy);
        else ctx.lineTo(dx, dy);
      }
      ctx.closePath();
      ctx.fillStyle = '#29334d';
      ctx.fill();
      ctx.strokeStyle = '#9d9ead';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  });
  const shell = mesh(new THREE.SphereGeometry(0.43, 16, 12), standard('#ffffff', { map: texture, roughness: 0.65 }), ball);
  shell.castShadow = true;
  const ground = flatCircle(scene, new THREE.MeshBasicMaterial({ color: '#141b24', transparent: true, opacity: 0.42, depthWrite: false }), 0.64, 0.025);
  const glow = mesh(new THREE.SphereGeometry(0.55, 12, 8), new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.24, depthWrite: false }), ball);
  glow.visible = false;
  return { ball, shell, ground, glow };
}

function setTrail(scene, color) {
  const geometry = new THREE.BufferGeometry();
  const points = new THREE.BufferAttribute(new Float32Array(TRAIL_LIMIT * 3 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const colors = new THREE.BufferAttribute(new Float32Array(TRAIL_LIMIT * 3 * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const indices = [];
  for (let i = 0; i < TRAIL_LIMIT - 1; i++) {
    const start = 3 * i;
    indices.push(start, start + 1, start + 3, start + 1, start + 4, start + 3,
      start + 1, start + 2, start + 4, start + 2, start + 5, start + 4);
  }
  geometry.setAttribute('position', points);
  geometry.setAttribute('color', colors);
  geometry.setIndex(indices);
  const material = new THREE.MeshBasicMaterial({ color, vertexColors: true, transparent: true, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const ribbon = mesh(geometry, material, scene);
  ribbon.frustumCulled = false;
  ribbon.visible = false;
  return { ribbon, points, colors, geometry };
}

function updateTrail(trail, samples, camera, curled, wide) {
  const count = Math.min(samples?.length || 0, TRAIL_LIMIT);
  trail.ribbon.visible = count > 1;
  if (count < 2) return;
  const start = samples.length - count;
  const current = vertex(0, 0, 0);
  const heading = vertex(0, 0, 0);
  const orthogonal = vertex(0, 0, 0);
  for (let i = 0; i < count; i++) {
    const sample = samples[start + i];
    const before = samples[start + Math.max(0, i - 1)];
    const later = samples[start + Math.min(count - 1, i + 1)];
    const strength = i / (count - 1);
    current.set(sample.x, (sample.z || 0) + 0.4, -sample.y);
    heading.set(later.x - before.x, (later.z || 0) - (before.z || 0), before.y - later.y);
    orthogonal.subVectors(camera.position, current).cross(heading).normalize().multiplyScalar((wide ? 0.58 : 0.19) * strength);
    for (let edge = 0; edge < 3; edge++) {
      const sign = edge - 1;
      trail.points.setXYZ(i * 3 + edge, current.x + orthogonal.x * sign, current.y + orthogonal.y * sign, current.z + orthogonal.z * sign);
      trail.colors.setXYZW(i * 3 + edge, curled ? 0.76 : 1, curled ? 1 : 0.86, curled ? 1 : 0.52,
        edge === 1 ? strength * (wide ? 0.62 : 0.52) : 0);
    }
  }
  trail.geometry.setDrawRange(0, (count - 1) * 12);
  trail.points.needsUpdate = trail.colors.needsUpdate = true;
}

function updateCamera(camera, target, state, dt, firstFrame) {
  const { ball, phase, camera: view = {} } = state;
  const zoom = between(view.zoom || 1, 0.74, 1.64);
  const panoramic = phase === 'ready';
  const lookX = panoramic ? 0 : between((view.x ?? ball.x) * 0.88, -30, 30);
  const lookY = panoramic ? 1 : between((view.y ?? ball.y) * 0.92, -42, 42);
  const position = panoramic ? vertex(38, 102, 83) : vertex(lookX + 24, 58 / Math.sqrt(zoom), -lookY + 57 / Math.sqrt(zoom));
  const direction = vertex(lookX, 0.2, -lookY - (panoramic ? 0 : 5));
  const cinematic = between(view.cinematic || 0, 0, 1);
  if (cinematic > 0) {
    const goalY = view.goalY ?? (ball.y >= 0 ? HALF_LENGTH : -HALF_LENGTH);
    const old = state.effects?.trail?.at(-6);
    const forward = vertex(old ? ball.x - old.x : ball.x * -0.27, 0, old ? old.y - ball.y : ball.y - goalY);
    if (forward.lengthSq() < 0.04) forward.z = Math.sign(ball.y - goalY) || -1;
    forward.normalize();
    const curve = view.curve || 1;
    const side = vertex(-forward.z * curve, 0, forward.x * curve);
    const close = vertex(ball.x, 5.1 + (ball.z || 0) * 0.49, -ball.y).addScaledVector(forward, -12).addScaledVector(side, 6.4);
    const focus = vertex(ball.x, 0.74 + (ball.z || 0) * 0.65, -ball.y).addScaledVector(forward, 6.6);
    position.lerp(close, cinematic);
    direction.lerp(focus, cinematic);
  }
  const blend = firstFrame ? 1 : 1 - Math.exp(-dt * (cinematic ? 8.5 : 4.8));
  camera.position.lerp(position, blend);
  target.lerp(direction, blend);
  const narrowFrame = Math.max(0, 1.2 - camera.aspect) * 18;
  camera.fov = interpolate(camera.fov, panoramic ? 43 + narrowFrame : interpolate(40, 48, cinematic), blend);
  camera.updateProjectionMatrix();
  camera.lookAt(target);
}

function canvasDimensions(canvas) {
  return { width: Math.max(canvas.clientWidth, 1), height: Math.max(canvas.clientHeight, 1) };
}

function createFlatFallback(canvas, options) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器无法绘制球场。');
  return {
    render(state) {
      const { width, height } = canvasDimensions(canvas);
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      const scale = Math.min(width / (FIELD_WIDTH + 7), height / (FIELD_LENGTH + 7));
      const left = (width - FIELD_WIDTH * scale) / 2;
      const top = (height - FIELD_LENGTH * scale) / 2;
      const x = value => left + (value + HALF_WIDTH) * scale;
      const y = value => top + (HALF_LENGTH - value) * scale;
      ctx.fillStyle = '#221d31';
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = options.fieldColor || '#377b54';
      ctx.fillRect(left, top, FIELD_WIDTH * scale, FIELD_LENGTH * scale);
      ctx.strokeStyle = '#eaf4e0';
      ctx.lineWidth = 1;
      ctx.strokeRect(left, top, FIELD_WIDTH * scale, FIELD_LENGTH * scale);
      ctx.beginPath();
      ctx.moveTo(left, y(0));
      ctx.lineTo(left + FIELD_WIDTH * scale, y(0));
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x(0), y(0), scale * 9.15, 0, Math.PI * 2);
      ctx.stroke();
      for (const end of [-HALF_LENGTH, HALF_LENGTH]) ctx.strokeRect(x(-GOAL_WIDTH / 2), y(end), GOAL_WIDTH * scale, -Math.sign(end) * 4 * scale);

      const samples = state.effects?.trail || [];
      if (samples.length > 1) {
        ctx.beginPath();
        ctx.moveTo(x(samples[0].x), y(samples[0].y));
        for (const point of samples) ctx.lineTo(x(point.x), y(point.y));
        ctx.lineWidth = 2;
        ctx.strokeStyle = options.accentColor || '#87dddf';
        ctx.stroke();
      }
      for (const player of state.players) {
        ctx.beginPath();
        ctx.arc(x(player.x), y(player.y), Math.max(scale * 0.82, 2), 0, Math.PI * 2);
        ctx.fillStyle = player.side === 'home' ? options.homeColor || '#45dfec' : options.awayColor || '#ff775d';
        ctx.fill();
        if (player.selected) { ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.4; ctx.stroke(); }
      }
      ctx.beginPath();
      ctx.arc(x(state.ball.x), y(state.ball.y), Math.max(2, scale / 2), 0, Math.PI * 2);
      ctx.fillStyle = '#f8f5ee';
      ctx.fill();
    },
    dispose() {},
  };
}

export function createFootballRenderer(canvas, options = {}) {
  const { fieldColor = '#357a50', homeColor = '#30cddd', awayColor = '#ea725b', accentColor = '#85e8de' } = options;
  const context = canvas.getContext('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
  if (!context) return createFlatFallback(canvas, options);

  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(43, 1, 0.14, 280);
  const target = vertex(0, 0, 0);
  addLighting(scene);
  const sky = addSky(scene);
  createPitch(scene, renderer, fieldColor, accentColor);
  addStadium(scene, accentColor);
  addGoal(scene, 1);
  addGoal(scene, -1);

  const actors = new Map();
  const anatomy = playerGeometries();
  const ball = setBall(scene, accentColor);
  const trail = setTrail(scene, accentColor);
  const streak = setTrail(scene, '#e4f6ff');
  let elapsed = 0;
  let lastTime = 0;
  let width = 0;
  let height = 0;

  function render(state) {
    const frameSize = canvasDimensions(canvas);
    if (frameSize.width !== width || frameSize.height !== height) {
      width = frameSize.width;
      height = frameSize.height;
      camera.aspect = width / height;
      renderer.setSize(width, height, false);
    }
    const now = performance.now();
    const dt = lastTime ? between((now - lastTime) / 1000, 0.004, 0.08) : 1 / 60;
    elapsed += dt;
    for (const player of state.players) {
      let actor = actors.get(player.id);
      if (!actor) {
        actor = addPlayer(scene, anatomy, player, player.side === 'home' ? homeColor : awayColor, accentColor, actors.size);
        actors.set(player.id, actor);
      }
      actor.lastFrame = now;
      actor.root.visible = true;
      updatePlayer(actor, player, dt, elapsed);
    }
    for (const actor of actors.values()) if (actor.lastFrame !== now) actor.root.visible = false;

    const { x, y, z = 0 } = state.ball;
    const { trail: samples, powerShot, curled } = state.effects || {};
    ball.ball.position.set(x, z + 0.43, -y);
    ball.ground.position.set(x, 0.026, -y);
    ball.ground.material.opacity = between(0.42 - z * 0.07, 0.11, 0.42);
    ball.ground.scale.setScalar(1 + Math.min(z * 0.16, 0.42));
    ball.shell.rotation.x += dt * (powerShot ? 13 : 3.7);
    ball.shell.rotation.y += dt * (curled ? 11 : 2.5);
    ball.glow.visible = Boolean((curled || powerShot) && (samples?.length || 0) > 1);
    updateCamera(camera, target, state, dt, lastTime === 0);
    sky.position.copy(camera.position);
    updateTrail(trail, samples, camera, curled, true);
    updateTrail(streak, samples, camera, curled, false);
    lastTime = now;
    renderer.render(scene, camera);
  }

  function dispose() {
    const resources = new Set(Object.values(anatomy));
    scene.traverse(item => {
      if (item.geometry) resources.add(item.geometry);
      if (item.shadow?.map) resources.add(item.shadow.map);
      if (!item.material) return;
      resources.add(item.material);
      if (item.material.map) resources.add(item.material.map);
    });
    for (const resource of resources) resource.dispose();
    renderer.dispose();
  }

  return { render, dispose };
}
