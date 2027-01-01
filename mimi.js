// One canvas follows the visible sheep. Keep the PNG until the first frame succeeds.
const mimiView = (() => {
  let model, loading, target, count;
  function update(image, snacks) {
    target = image;
    count = snacks;
    if (model) return model.show(image, snacks);
    if (!image || loading) return;
    loading = true;
    const script = document.createElement("script");
    script.src = "./vendor/three-mimi.min.js";
    script.onerror = () => { loading = false; };
    script.onload = () => {
      try {
        model = createMimi(window.MimiThree);
        model.show(target, count);
      } catch (error) {
        console.warn("미미 3D 초기화 실패", error);
      }
    };
    document.head.append(script);
  }
  return { update };
})();

function createMimi(T) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  const canvas = renderer.domElement;
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", characterLabels.sheep3d);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;

  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-128, 128, 128, -128, 1, 800);
  camera.position.set(0, 144, 420);
  camera.lookAt(0, 104, 0);
  scene.add(new T.HemisphereLight(0xfffaff, 0xffdcc1, 1.58));
  const fill = new T.DirectionalLight(0xfff7f4, .78);
  fill.position.set(90, 35, 180);
  scene.add(fill);
  const key = new T.DirectionalLight(0xfff4e7, 1.55);
  key.position.set(-220, 360, 200);
  key.target.position.y = 105;
  key.castShadow = true;
  Object.assign(key.shadow.camera, { left: -140, right: 140, top: 140, bottom: -140, far: 550 });
  key.shadow.mapSize.set(512, 512);
  key.shadow.normalBias = 1.1;
  scene.add(key, key.target);
  const rim = new T.DirectionalLight(0xffecd9, 2.1);
  rim.position.set(120, 170, -160);
  scene.add(rim);

  const wool = 0xe03940, skinTone = 0xffd4a8, hoof = 0x75422f;
  // A fine, fixed grain in UV space moves with the skin, even during growth.
  const skin = document.createElement("canvas");
  skin.width = 512;
  skin.height = 256;
  const brush = skin.getContext("2d");
  const grain = brush.createImageData(skin.width, skin.height);
  let seed = 97;
  for (let i = 0; i < grain.data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const value = 214 + (seed >>> 27);
    grain.data.set([value, value, value, 255], i);
  }
  brush.putImageData(grain, 0, 0);
  const skinMap = new T.CanvasTexture(skin);
  const sphere = new T.SphereGeometry(1, 36, 24);
  function group(parent, x = 0, y = 0, z = 0) {
    const obj = new T.Group();
    obj.position.set(x, y, z);
    parent.add(obj);
    return obj;
  }
  function mesh(parent, geometry, color, roughness = .76) {
    const material = color === null ? new T.MeshBasicMaterial({ color: 0xffffff }) :
      new T.MeshStandardMaterial({ color, roughness });
    if (color === wool || color === skinTone) {
      material.map = skinMap;
      material.bumpMap = skinMap;
      material.bumpScale = color === wool ? .62 : .12;
    }
    const obj = new T.Mesh(geometry, material);
    obj.castShadow = obj.receiveShadow = color !== null;
    parent.add(obj);
    return obj;
  }
  function oval(parent, color, x, y, z, a, b, c, tilt = 0, roughness) {
    const obj = mesh(parent, sphere, color, roughness);
    obj.position.set(x, y, z);
    obj.scale.set(a, b, c);
    obj.rotation.z = tilt;
    return obj;
  }
  // Vary the radius along a curved spine for facial details.
  function tube(parent, color, points, radius, tip = radius) {
    const path = new T.CatmullRomCurve3(points.map(p => new T.Vector3(...p)));
    const geo = new T.TubeGeometry(path, 32, radius, 16);
    const pos = geo.attributes.position;
    for (let i = 0; i <= 32; i++) {
      const center = path.getPointAt(i / 32);
      for (let j = 0; j <= 16; j++) {
        const k = i * 17 + j;
        const v = new T.Vector3().fromBufferAttribute(pos, k).lerp(center, (1 - tip / radius) * i / 32);
        pos.setXYZ(k, v.x, v.y, v.z);
      }
    }
    geo.computeVertexNormals();
    const body = mesh(parent, geo, color);
    const start = oval(parent, color, ...points[0], radius, radius, radius);
    const end = oval(parent, color, ...points.at(-1), tip, tip, tip);
    if (radius < 2) {
      body.castShadow = start.castShadow = end.castShadow = false;
    }
  }
  // Paint directly on the curved surface so the markings follow its expansion.
  function paint(obj, tint, weight, segments = 144) {
    const geometry = obj.geometry = new T.SphereGeometry(1, segments, segments*.75);
    const positions = geometry.attributes.position;
    const colors = [];
    const accent = new T.Color(tint);
    for (let i = 0; i < positions.count; i++) {
      const factor = weight(positions.getX(i), positions.getY(i), positions.getZ(i));
      colors.push(...obj.material.color.clone().lerp(accent, factor).toArray());
    }
    geometry.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
    obj.material.color.set(0xffffff);
    obj.material.vertexColors = true;
  }
  // Displace a single surface into overlapping locks of fleece. The nearest
  // tuft also controls shading so the valleys stay soft when the body grows.
  function fleece(parent, x, y, z, a, b, c, density, fluff) {
    const obj = oval(parent, wool, x, y, z, a, b, c);
    const locks = Array.from({length:density}, (_, i) => {
      const v = 1 - 2*(i+.5)/density;
      const radius = Math.sqrt(1-v*v), angle = i*2.399963;
      return [radius*Math.cos(angle), v, radius*Math.sin(angle)];
    });
    const segments = density > 100 ? 144 : 64;
    obj.geometry = new T.SphereGeometry(1, segments, segments*.75);
    obj.geometry.setAttribute("color", new T.Float32BufferAttribute(
      new Float32Array(obj.geometry.attributes.position.count * 3), 3));
    obj.material.vertexColors = true;
    const {position, color} = obj.geometry.attributes;
    for (let i=0; i<position.count; i++) {
      const u = position.getX(i), v = position.getY(i), w = position.getZ(i);
      // Bend the rows of tufts slightly so they don't form a regular grid.
      const a = .046*Math.sin(12*v+3*w) + .025*Math.sin(17*u-8*v);
      const x = u*Math.cos(a)-w*Math.sin(a), z = w*Math.cos(a)+u*Math.sin(a);
      let sum = 0;
      for (const lock of locks) {
        const d = (1-x*lock[0]-v*lock[1]-z*lock[2])*density;
        if (d < 7) sum += Math.exp(-2.4*d);
      }
      const tuft = Math.pow(sum, .28);
      const scale = 1 + fluff*tuft*(1+.16*Math.sin(13*u+7*v-5*w));
      const light = (.83 + .17*tuft) * (1 - .14*Math.max(0,-v));
      position.setXYZ(i,u*scale,v*scale,w*scale);
      color.setXYZ(i,light,light,light);
    }
    obj.geometry.computeVertexNormals();
    return obj;
  }

  const root = group(scene);
  // Only the planted hooves stay in root space. Motion travels up the spine.
  const pelvis = group(root);
  const spine = group(pelvis);
  const shoulders = group(spine);
  const neck = group(spine);
  const body = fleece(spine,0,65,0,31,43,29,168,.108);
  const tail = fleece(pelvis,31,48,-13,11,11,11,42,.14);
  const head = group(neck,0,39,0);
  fleece(head,0,3,-6,51,47,41,172,.115);
  const face = oval(head,skinTone,0,-7,12,43,36,35);
  paint(face,0xff856c,(x,y,z) => z < 0 ? 0 :
    .78*Math.exp(-(((Math.abs(x)-.63)/.235)**2 + ((y+.32)/.2)**2)));
  const cheeks = face.geometry.attributes.position;
  for (let i=0; i<cheeks.count; i++) {
    const x = cheeks.getX(i), y = cheeks.getY(i), z = cheeks.getZ(i);
    cheeks.setX(i,x*(1+.095*Math.exp(-(((y+.42)/.34)**2))));
    if (z>0) cheeks.setZ(i,z+.085*Math.exp(-((x/.33)**2+((y+.31)/.3)**2)));
  }
  face.geometry.computeVertexNormals();
  // Shape the lower face separately so the eyes, nose and smile stay in place.
  const fullFace = face.geometry.clone();
  const jaw = fullFace.attributes.position;
  for (let i=0; i<jaw.count; i++) {
    const x = cheeks.getX(i), y = cheeks.getY(i), z = cheeks.getZ(i);
    const cheek = Math.exp(-(((y+.45)/.35)**2));
    const chin = smooth((-y-.42)/.54);
    const fold = Math.exp(-(((y+.72)/.15)**2)) * (1-x*x);
    jaw.setXYZ(i,
      x*(1+.15*cheek+.17*chin),
      y-.15*chin,
      z*(1+.31*chin+.12*cheek*x*x+.13*fold));
  }
  fullFace.computeVertexNormals();
  face.geometry.morphAttributes.position = [jaw];
  face.geometry.morphAttributes.normal = [fullFace.attributes.normal];
  face.updateMorphTargets();
  const brown = 0x61301e;
  oval(head,0xb66352,0,-14,49,4.9,2.75,2);
  tube(head,brown,[[0,-15,49],[0,-17,48.4],[0,-19,47.4]],.73);
  // Soft curled fringe around the forehead.
  for (let i=-3; i<=3; i++) {
    const x = i*11.6, y = 24 - i*i*.92 - (i===0?5:0) + Math.sin(i*2)*1.7;
    const z = 32 - i*i*1.42 + (i===0?2:0);
    const curl = group(head,x,y,z);
    curl.rotation.y = .205*i;
    curl.rotation.z = i*1.83;
    curl.scale.setScalar(i===0 ? 1.15 : .97+.09*Math.cos(i*3.7));
    oval(curl,wool,0,0,0,11,10,9);
    const spiral = Array.from({length:21},(_,j)=>{
      const angle = j*.405, r = 7.8-j*.32;
      return [r*Math.cos(angle),r*Math.sin(angle),7+j*.11-2.8*Math.exp(-j*.6)];
    });
    tube(curl,wool,spiral,2.45,1.55);
  }
  function clovenHoof(parent,y,z,size) {
    for (const side of [-1,1]) {
      oval(parent,hoof,side*3.65*size,y,z,4.65*size,5.9*size,7.4*size,side*.13);
    }
  }
  const limbs = [-1,1].map(s=>{
    const ear = group(head,s*43,9,-2);
    // Shape a cupped ear with a wool rim and pink interior.
    const shell = oval(ear,wool,0,-19,0,14,27,10);
    paint(shell,0xffab90,(x,y,z) => z<=0 ? 0 :
      Math.min(1,Math.max(0,(z-.53)*3.3))*(.8-.16*y), 64);
    const vertices = shell.geometry.attributes.position;
    for (let i=0; i<vertices.count; i++) {
      const y = vertices.getY(i), z = vertices.getZ(i);
      vertices.setX(i,vertices.getX(i)*(1-.17*y));
      vertices.setZ(i,z-.68*Math.max(0,z)**4+.19*y*y);
    }
    shell.geometry.computeVertexNormals();
    oval(head,0xe6ad72,s*33,39,6,5.3,10,5,-s*.45);
    tube(head,0x935735,[[s*14,7,42],[s*19,9,40],[s*24,7,37]],1.4,.9);
    const eye = group(head,s*19,-5,43);
    eye.rotation.y = s*.32;
    oval(eye,0xfff8eb,0,0,0,9.2,10,4.1);
    const iris = group(eye);
    oval(iris,0x85431d,0,0,1.3,8.3,9.4,4.5,0,.3);
    oval(iris,0x271710,0,.65,3.4,6.95,7.85,3.5,0,.23);
    oval(eye,null,-2.6,3.8,6.6,2.1,2.1,.65);
    oval(eye,null,3,-3,6.35,.85,.85,.5);
    tube(eye,brown,[[-s*7,5,2],[0,9,3],[s*7,5.5,2],[s*11,6,1]],1.15,.52);
    const closed = group(head,s*19,-7,45);
    closed.rotation.y = s*.32;
    tube(closed,brown,[[-s*8,1,0],[0,-1.2,1],[s*9,1,0]],.97,.72);
    tube(head,brown,[[0,-19,47.4],[s*4,-21.4,46.2],[s*7,-21,45.8],[s*9,-19,45.8]],.78);
    const foot = group(root);
    const leg = oval(foot,skinTone,0,22,0,8.8,23,9.5);
    leg.geometry = sphere.clone();
    const hip = group(pelvis);
    clovenHoof(foot,6,3,1.07);
    const arm = group(shoulders);
    fleece(arm,0,-11,1,10.6,18,11,51,.145);
    const elbow = group(arm,0,-19,2);
    oval(elbow,skinTone,0,-7,1,8,10,8);
    clovenHoof(elbow,-14,3,.94);
    return {s,eye,iris,closed,arm,elbow,ear,foot,hip,leg};
  });

  // Bend the continuous leg mesh between its fixed ankle and moving hip.
  // Always sample the rest geometry so a pose never accumulates distortion.
  const offset = new T.Vector3();
  function bendLeg(leg, hip, foot, load) {
    // The idle breathing cycle is entirely above the pelvis.
    if (!pelvis.rotation.z && !load && !leg.userData.bent) return;
    leg.userData.bent = Boolean(pelvis.rotation.z || load);
    hip.getWorldPosition(offset);
    foot.worldToLocal(offset);
    const rest = sphere.attributes.position;
    const pos = leg.geometry.attributes.position;
    for (let i=0; i<rest.count; i++) {
      const y = rest.getY(i);
      const weight = Math.max(0,Math.min(1,(22+23*y-6)/32));
      const knee = 4*weight*(1-weight);
      pos.setXYZ(i,
        rest.getX(i)+offset.x*weight/leg.scale.x,
        y+(offset.y-38)*weight/leg.scale.y,
        rest.getZ(i)+(offset.z*weight+6*load*knee)/leg.scale.z);
    }
    pos.needsUpdate = true;
    leg.geometry.computeVertexNormals();
  }

  const pad = document.createElement("canvas");
  pad.width = pad.height = 128;
  const ctx = pad.getContext("2d");
  const fade = ctx.createRadialGradient(64,64,0,64,64,64);
  fade.addColorStop(0, "rgba(65,42,29,.31)");
  fade.addColorStop(1, "rgba(65,42,29,0)");
  ctx.fillStyle = fade;
  ctx.fillRect(0,0,128,128);
  const shadow = new T.Mesh(new T.PlaneGeometry(1,1),
    new T.MeshBasicMaterial({map:new T.CanvasTexture(pad), transparent:true, depthWrite:false}));
  shadow.position.set(0, 0, -17);
  scene.add(shadow);
  for (const {foot} of limbs) {
    const contact = shadow.clone();
    contact.scale.set(52, 12, 1);
    contact.position.set(0, 0, 8);
    foot.add(contact);
  }

  // Advance only on visible animation frames. Alternate gestures with a quiet pause.
  let gesture = "tilt";
  let gestureTime = -5 - Math.random()*3;
  let tiltSide = 1;
  let elapsed = 0, blinkTime = -2.6;
  function smooth(value) {
    const x = Math.max(0,Math.min(1,value));
    return x*x*(3-2*x);
  }
  function envelope(time, duration, rise, fall) {
    return smooth(time/rise)*smooth((duration-time)/fall);
  }
  function advanceGesture(seconds) {
    elapsed += seconds;
    blinkTime += seconds;
    if (blinkTime > .26) blinkTime = -2.8-Math.random()*3.1;
    gestureTime += seconds;
    const duration = gesture === "tilt" ? 2.2 : 1.8;
    if (gestureTime >= duration) {
      gesture = gesture === "tilt" ? "greet" : "tilt";
      gestureTime = -14 - Math.random()*10;
      if (gesture === "tilt") tiltSide *= -1;
    }
    return envelope(gestureTime,duration,.61,.95);
  }

  function pose(t,progress,amount) {
    const growth = progress*(2-progress);
    face.morphTargetInfluences[0] = progress;
    head.scale.set(1+.16*progress,1+.05*progress,1+.12*progress);
    // Legs initiate the weight shift. Shoulders, neck and ears settle in turn.
    const tilting = gesture === "tilt";
    const duration = tilting ? 2.2 : 1.8;
    const delayed = delay => amount ? envelope(gestureTime-delay,duration-delay,.57,.95-1.55*delay) : 0;
    const shift = tilting ? tiltSide*amount : 0;
    const lean = tilting ? tiltSide*delayed(.09) : 0;
    const tilt = tilting ? tiltSide*delayed(.19) : 0;
    const greet = tilting ? 0 : amount;
    const bow = tilting ? 0 : delayed(.16);
    const follow = delayed(.31);
    const phase = t*1.63+.14*Math.sin(t*.76);
    const breath = Math.sin(phase), lift = 1.16*Math.sin(phase-.24);
    const width = (31+progress*52)*(1+breath*.009);
    const depth = 29+progress*29;
    root.position.y = 6-8*growth;
    shadow.position.y = root.position.y;
    const stance = 15+progress*19;
    const settle = 1.8*Math.abs(shift)+4.2*greet;
    pelvis.position.set(-(4+growth)*shift,38-settle,-2.6*greet);
    pelvis.rotation.z = .052*shift;
    spine.rotation.set(.107*bow,.026*Math.sin(t*.87)-.048*lean,.055*lean);
    body.position.y = 29+growth*5+lift*.5;
    body.scale.set(width,39+growth*13+lift*.5-.35*settle,depth+breath*.65);
    shoulders.position.set(0,52+growth*12+lift,0);
    shoulders.rotation.z = .04*lean;
    neck.position.set(0,68+growth*16+lift,0);
    neck.rotation.set(.012+.016*breath+.133*bow,
      .032*Math.sin(t*1.12)-.033*tilt, .021*Math.sin(t*.82)+.117*tilt);
    tail.position.x = width*.97;
    tail.position.y = 11+growth*3+breath;
    const blink = reduced.matches ? 0 : Math.max(envelope(blinkTime,.26,.09,.14),
      greet ? envelope(gestureTime-.47,.68,.16,.21) : 0);
    for (const {s,eye,iris,closed,arm,elbow,ear,foot,hip,leg} of limbs) {
      eye.visible = blink < .82;
      closed.visible = !eye.visible;
      eye.scale.y = 1-.93*blink;
      eye.position.y = -5-1.9*blink;
      iris.position.set(-.83*tilt,-.65*bow,0);
      // Ears lag the head on the way up and settle after the head straightens.
      const lag = follow-(tilting ? Math.abs(tilt) : bow);
      ear.rotation.z = s*(.69+.032*Math.sin(phase-.55+s*.13)-.11*greet)
        + (tilting ? tiltSide*.23*lag-.07*tilt : 0);
      ear.rotation.x = .035*Math.sin(phase-.7)+.12*bow+.15*lag;
      ear.rotation.y = -s*.24;
      // Bring the hooves together in front of the belly at every growth stage.
      arm.position.set(s*(width*.72-6*growth*greet),0,depth*.76+4*greet);
      arm.rotation.z = -s*(.43+.018*breath+.44*growth*greet)-.10*lean;
      arm.rotation.x = -.49-.52*greet+.017*Math.sin(phase-.38)+s*.105*lean;
      elbow.rotation.x = -.32*bow+s*.13*tilt;
      elbow.rotation.z = -.085*tilt;
      arm.scale.setScalar(1+.22*growth);
      foot.position.x = hip.position.x = s*stance;
      foot.scale.set(1+.29*growth,1,1+.24*growth);
      const load = greet+Math.max(0,-s*shift)*.65;
      bendLeg(leg,hip,foot,load);
    }
    shadow.scale.set(124+progress*112,19,1);
  }

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let image, frame, last = 0, growth = 0, goal = 0, visible = true;
  function draw(now) {
    if (!image || document.hidden || !visible || renderer.getContext().isContextLost()) return;
    if (reduced.matches || Math.abs(goal-growth) > .001 || now-last >= 32) {
      const dt = Math.min(100, now-last);
      last = now;
      growth = reduced.matches || Math.abs(goal-growth)<.001
        ? goal : goal + (growth-goal)*Math.exp(-dt/145);
      const amount = reduced.matches ? 0 : advanceGesture(dt/1000);
      pose(reduced.matches ? 0 : elapsed, growth, amount);
      renderer.render(scene, camera);
      image.hidden = true;
    }
    if (!reduced.matches) frame = requestAnimationFrame(draw);
  }
  function restart() {
    cancelAnimationFrame(frame);
    last = performance.now()-40;
    frame = requestAnimationFrame(draw);
  }
  function show(next, count) {
    const level = getImageLevelByThresholds(count, SHEEP_IMAGE_LEVEL_THRESHOLDS);
    const target = (level - 1) / (MAX_AVAILABLE_IMAGE_LEVEL - 1);
    if (image === next && goal === target) return;
    goal = target;
    if (image === next) {
      if (image && reduced.matches) restart();
      return;
    }
    if (image) image.hidden = false;
    canvas.remove();
    image = next;
    cancelAnimationFrame(frame);
    if (!image) return;
    growth = goal;
    const preview = image.id === "settingsCharacterPreview";
    canvas.className = preview ? "mimi-preview" : "mimi-main";
    const size = Math.round((preview ? 170 : 290)*Math.min(devicePixelRatio, 2));
    renderer.setSize(size, size, false);
    image.hidden = !canvas.hidden;
    image.after(canvas);
    restart();
  }
  document.addEventListener("visibilitychange", restart);
  reduced.addEventListener("change", restart);
  canvas.addEventListener("webglcontextlost", () => {
    if (image) image.hidden = false;
    canvas.hidden = true;
  });
  canvas.addEventListener("webglcontextrestored", () => {
    canvas.hidden = false;
    restart();
  });
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    restart();
  }).observe(canvas);
  return { show };
}


