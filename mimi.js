// Both characters use one WebGL context, even when switching previews.
const character3DView = (() => {
  let view, loading, target, count, type;
  function load() {
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "./vendor/three-mimi.min.js";
        script.onerror = reject;
        script.onload = resolve;
        document.head.append(script);
      }).then(() => {
        view = createCharacterView(window.MimiThree);
        if (target) view.show(target, count, type);
        return view;
      }).catch(error => {
        loading = null;
        throw error;
      });
    }
    return loading;
  }
  function supports(type) {
    return type === "sheep3d" || type === "pig3d";
  }
  function update(image, snacks, character) {
    type = character;
    target = supports(type) ? image : null;
    count = snacks;
    if (view) return view.show(target, count, type);
    if (target && !loading) load().catch(error => console.warn("3D 캐릭터 로드 실패", error));
  }
  async function snapshot(type, count, size) {
    return (await load()).snapshot(type, count, size);
  }
  return { update, supports, snapshot };
})();

function createCharacterView(T) {
  const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
  const canvas = renderer.domElement;
  canvas.setAttribute("role", "img");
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

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const models = new Map();
  let model;
  let image, frame, last = 0, growth = 0, goal = 0, visible = true;
  function draw(now) {
    if (!image || document.hidden || !visible || renderer.getContext().isContextLost()) return;
    if (reduced.matches || Math.abs(goal-growth) > .001 || now-last >= 32) {
      const dt = Math.min(100, now-last);
      last = now;
      growth = reduced.matches || Math.abs(goal-growth)<.001
        ? goal : goal + (growth-goal)*Math.exp(-dt/145);
      model.animate(dt/1000, growth);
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
  function getModel(type) {
    if (!models.has(type)) models.set(type, createAnimal(T, type === "pig3d", reduced));
    return models.get(type);
  }
  function getGrowth(type, count) {
    const thresholds = type === "pig3d" ? PIG_IMAGE_LEVEL_THRESHOLDS : SHEEP_IMAGE_LEVEL_THRESHOLDS;
    return (getImageLevelByThresholds(count, thresholds) - 1) / (MAX_AVAILABLE_IMAGE_LEVEL - 1);
  }
  function snapshot(type, count, size) {
    if (renderer.getContext().isContextLost()) throw new Error("WebGL context lost");
    const animal = getModel(type);
    const copy = document.createElement("canvas");
    copy.width = copy.height = size;
    const previousSize = canvas.width;
    try {
      if (model && model !== animal) scene.remove(model.group);
      if (model !== animal) scene.add(animal.group);
      renderer.setSize(size, size, false);
      animal.still(getGrowth(type, count));
      renderer.render(scene, camera);
      // Copy before WebGL clears its drawing buffer.
      copy.getContext("2d").drawImage(canvas, 0, 0);
      return copy;
    } finally {
      if (animal !== model) {
        scene.remove(animal.group);
        if (model) scene.add(model.group);
      }
      renderer.setSize(previousSize, previousSize, false);
      if (image) {
        model.animate(0, growth);
        renderer.render(scene, camera);
      }
    }
  }
  function show(next, count, type) {
    const target = next ? getGrowth(type, count) : 0;
    const same = image === next && (!next || model === models.get(type));
    if (same && goal === target) return;
    goal = target;
    if (same) {
      if (image && reduced.matches) restart();
      return;
    }
    if (image) image.hidden = false;
    canvas.remove();
    image = next;
    cancelAnimationFrame(frame);
    if (!image) return;
    if (model) scene.remove(model.group);
    model = getModel(type);
    scene.add(model.group);
    canvas.setAttribute("aria-label", characterLabels[type]);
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
  return { show, snapshot };
}

function createAnimal(T, pig, reduced) {
  const scene = new T.Group();
  const wool = 0xff7979, skinTone = pig ? 0xffc4b9 : 0xffd4a8, hoof = pig ? 0xb26050 : 0x75422f;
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
  const body = pig ? oval(spine,skinTone,0,65,0,31,43,29)
    : fleece(spine,0,65,0,31,43,29,168,.108);
  const tail = pig ? group(pelvis,0,0,-9) : fleece(pelvis,31,48,-13,11,11,11,42,.14);
  if (pig) {
    // A pear-shaped belly with a shallow dimple below the front hooves.
    body.geometry = new T.SphereGeometry(1,144,108);
    const belly = body.geometry.attributes.position;
    for (let i=0; i<belly.count; i++) {
      const x = belly.getX(i), y = belly.getY(i), z = belly.getZ(i);
      const dimple = z>0 ? .055*Math.exp(-((x/.055)**2+((y+.38)/.05)**2)) : 0;
      belly.setXYZ(i,x*(1-.14*y),y,z*(1-.1*y)-dimple);
    }
    body.geometry.computeVertexNormals();
    tube(tail,0xffaaa0,[[-7,1,0],[5,0,1],[12,4,2],[12,10,3],
      [7,12,4],[4,9,5],[6,6,6]],2.65,1.55);
  }
  const head = group(neck,0,39,0);
  const hood = pig ? null : fleece(head,0,3,-6,51,47,41,172,.115);
  const face = pig ? oval(head,skinTone,0,0,7,49,45,40)
    : oval(head,skinTone,0,-7,12,43,36,35);
  paint(face,pig ? 0xff786f : 0xff856c,(x,y,z) => z < 0 ? 0 :
    .78*Math.exp(-(((Math.abs(x)-.63)/.235)**2 + ((y+(pig ? .43 : .32))/.2)**2)));
  const cheeks = face.geometry.attributes.position;
  for (let i=0; i<cheeks.count; i++) {
    const x = cheeks.getX(i), y = cheeks.getY(i), z = cheeks.getZ(i);
    const fullness = pig ? .26*smooth((.26-y)/1.06) : .09*smooth((.2-y)/.9);
    cheeks.setX(i,x*(1+fullness));
    if (pig && y<0) cheeks.setY(i,y*(1+.18*x*x));
    if (z>0) cheeks.setZ(i,z+.085*Math.exp(-((x/.33)**2+((y+.31)/.3)**2)));
  }
  face.geometry.computeVertexNormals();
  // Shape the lower face separately so the eyes, nose and smile stay in place.
  const fullFace = face.geometry.clone();
  const jaw = fullFace.attributes.position;
  for (let i=0; i<jaw.count; i++) {
    const x = cheeks.getX(i), y = cheeks.getY(i), z = cheeks.getZ(i);
    // Spread the volume over the whole jaw, keeping the muzzle smooth.
    const cheek = smooth((.34-y)/1.15);
    const chin = smooth((-y-.36)/.64);
    jaw.setXYZ(i,
      x*(1+(pig ? .22 : .27)*cheek),
      y-.08*chin,
      z*(1+.16*cheek*x*x+.1*chin));
  }
  fullFace.computeVertexNormals();
  face.geometry.morphAttributes.position = [jaw];
  face.geometry.morphAttributes.normal = [fullFace.attributes.normal];
  face.updateMorphTargets();
  const fitNeck = createNeckSurface(hood || face);

  // Replace the overlapping caps with a strip whose ends follow the jaw and chest.
  function createNeckSurface(upper) {
    const columns = 144, stride = columns+1, rows = 16;
    const jawRow = pig ? 86 : 82, chestRow = pig ? 39 : 33;
    // Sample over several rows so individual curls don't pull the neckline into spikes.
    const step = pig ? stride : 5*stride;
    // SphereGeometry has one triangle per column at the pole, two elsewhere.
    const ringStart = row => (2*row-1)*columns*3;
    upper.geometry.setDrawRange(0,ringStart(jawRow));
    body.geometry.setDrawRange(ringStart(chestRow),Infinity);
    const strip = new T.SphereGeometry(1,columns,rows,0,Math.PI*2,.2,2.7);
    const collar = mesh(spine,strip,pig ? skinTone : wool);
    collar.frustumCulled = false;
    const points = strip.attributes.position;
    const upperPoints = upper.geometry.attributes.position;
    const chest = body.geometry.attributes.position;
    // Reuse the fleece from the hidden caps so the curls continue across the neck.
    const curls = pig ? null : new Float32Array(points.count);
    if (!pig) {
      const light = new T.Float32BufferAttribute(new Float32Array(points.count*3),3);
      const topLight = upper.geometry.attributes.color;
      const bottomLight = body.geometry.attributes.color;
      for (let col=0; col<=columns; col++) {
        const top = jawRow*stride+col, bottom = chestRow*stride+col;
        for (let row=0; row<=rows; row++) {
          const i = row*stride+col, t = row/rows, blend = smooth(t);
          const shade = (1-blend)*topLight.getX(top+row*stride)
            + blend*bottomLight.getX(bottom-(rows-row)*stride);
          light.setXYZ(i,shade,shade,shade);
          const baseline = (1-blend)*topLight.getX(top)+blend*bottomLight.getX(bottom);
          curls[i] = (shade-baseline)*16*t*t*(1-t)*(1-t)*.52;
        }
      }
      strip.setAttribute("color",light);
      collar.material.vertexColors = true;
    }
    const transform = neck.matrix.clone();
    const a = new T.Vector3(), b = a.clone(), c = a.clone(), d = a.clone(), temp = a.clone();
    function jawPoint(out,i,progress) {
      out.fromBufferAttribute(upperPoints,i);
      if (pig) out.lerp(temp.fromBufferAttribute(jaw,i),progress);
      return out.applyMatrix4(transform);
    }
    return progress => {
      for (const part of [neck,head,upper,body]) part.updateMatrix();
      transform.copy(neck.matrix).multiply(head.matrix).multiply(upper.matrix);
      for (let col=0; col<=columns; col++) {
        const top = jawRow*stride+col, bottom = chestRow*stride+col;
        jawPoint(a,top,progress);
        jawPoint(b,top-step,progress);
        d.fromBufferAttribute(chest,bottom).applyMatrix4(body.matrix);
        c.fromBufferAttribute(chest,bottom+step).applyMatrix4(body.matrix);
        // Tangents at both boundaries keep the chin and shoulders rounded during bows.
        const span = Math.max(0,a.y-d.y);
        const front = Math.max(0,Math.sin(col/columns*Math.PI*2));
        b.sub(a).normalize().multiplyScalar(-Math.min(12+2*progress,span*.64)).add(a);
        c.sub(d).normalize().multiplyScalar(-Math.min(12+3*progress,span*.55)).add(d);
        for (let row=0; row<=rows; row++) {
          const t = row/rows, u = 1-t;
          temp.copy(a).multiplyScalar(u*u*u).addScaledVector(b,3*u*u*t)
            .addScaledVector(c,3*u*t*t).addScaledVector(d,t*t*t);
          // Tuck the throat under the chin without changing either end tangent.
          temp.z -= front*56*t*t*u*u;
          const i = row*stride+col;
          const radius = curls ? 1+curls[i] : 1;
          points.setXYZ(i,temp.x*radius,temp.y,temp.z*radius);
        }
      }
      points.needsUpdate = true;
      strip.computeVertexNormals();
    };
  }

  const brown = 0x61301e;
  const smile = group(head);
  const mouth = group(head,0,pig ? -26 : -21,pig ? 43.5 : 47.5);
  oval(mouth,0x55232a,0,0,0,5.6,5,1.6);
  oval(mouth,0xff8789,0,-2.6,1.3,3.6,1.7,.65);
  if (pig) {
    const snout = group(head,0,-14,49);
    const nose = oval(snout,0xff9086,0,0,0,13.1,9,6.7);
    nose.geometry = sphere.clone();
    const tip = nose.geometry.attributes.position;
    for (let i=0; i<tip.count; i++) {
      const y = tip.getY(i);
      tip.setX(i,tip.getX(i)*(1-.16*y));
      if (y<0) tip.setY(i,y+.17*y*y);
    }
    nose.geometry.computeVertexNormals();
    for (const s of [-1,1]) {
      oval(snout,0xb95450,s*5.4,.1,6.1,1.7,2.65,.8,s*.23);
    }
    tube(smile,brown,[[-7,-24,43.4],[-4,-26,43],[0,-26.6,42.7],
      [4,-26,43],[7,-24,43.4]],.73);
    tube(head,skinTone,[[6,39,18],[2,45,17],[-4,50,14],[-3,54,11],[2,56,10]],6,.36);
    tube(head,skinTone,[[-2,39,21],[-10,43,18],[-13,49,14]],4.7,.4);
  } else {
    addSheepFeatures();
  }
  function addSheepFeatures() {
    oval(head,0xb66352,0,-14,49,4.9,2.75,2);
    tube(smile,brown,[[-8,-19,47],[-4,-20.6,47.2],[0,-21,47.4],
      [4,-20.6,47.2],[8,-19,47]],.78);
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
  }
  function clovenHoof(parent,y,z,size) {
    for (const side of [-1,1]) {
      oval(parent,hoof,side*3.65*size,y,z,4.65*size,5.9*size,7.4*size,side*.13);
    }
  }
  const limbs = [-1,1].map(s=>{
    const ear = pig ? group(head,s*37,23,-4) : group(head,s*43,9,-2);
    const shell = pig ? oval(ear,skinTone,s*14,0,0,23,24,11)
      : oval(ear,wool,0,-19,0,14,27,10);
    paint(shell,pig ? 0xf48772 : 0xffab90,(x,y,z) => z<=0 ? 0 :
      Math.min(1,Math.max(0,(z-.53)*3.3))*(.8-.16*y), 64);
    const vertices = shell.geometry.attributes.position;
    for (let i=0; i<vertices.count; i++) {
      const y = vertices.getY(i), z = vertices.getZ(i);
      const x = vertices.getX(i);
      vertices.setX(i,pig ? x-s*.32*y*y : x*(1-.17*y));
      vertices.setZ(i,z-.68*Math.max(0,z)**4+(pig ? .5 : .19)*y*y);
    }
    shell.geometry.computeVertexNormals();
    if (pig) {
      // Fold the upper rim forward over the hollow of the ear.
      tube(ear,skinTone,[[-s*7,12,2],[s*4,21,6],[s*14,18,10],
        [s*23,9,13],[s*32,5,9]],5.4,5.9);
      tube(head,0x994c42,[[s*20,17.4,40.6],[s*24,18,39],[s*29,14.8,37.4]],1.48,.66);
    } else {
      oval(head,0xe6ad72,s*33,39,6,5.3,10,5,-s*.45);
      tube(head,0x935735,[[s*15,7.5,41.6],[s*19,9,40],[s*23,7.5,37.6]],1.4,.9);
    }
    const eye = pig ? group(head,s*22,-3,43) : group(head,s*19,-5,43);
    if (pig) eye.scale.x = 1.08;
    eye.rotation.y = s*.32;
    oval(eye,0xfff8eb,0,0,0,9.2,10,4.1);
    const iris = group(eye);
    oval(iris,0x85431d,0,0,1.3,8.3,9.4,4.5,0,.3);
    oval(iris,0x271710,0,.65,3.4,6.95,7.85,3.5,0,.23);
    oval(eye,null,pig ? -s*3 : -2.6,3.8,pig ? 7.2 : 6.6,2.1,2.1,.65);
    oval(eye,null,pig ? s*1.2 : 3,-3,6.35,.85,.85,.5);
    tube(eye,brown,[[-s*7,5,2],[0,9,3],[s*7,5.5,2],[s*11,6,1]],1.15,.52);
    const closed = pig ? group(head,s*22,-5,45) : group(head,s*19,-7,45);
    closed.rotation.y = s*.32;
    tube(closed,brown,[[-s*8,1,0],[0,-1.2,1],[s*9,1,0]],.97,.72);
    const foot = group(root);
    const leg = oval(foot,skinTone,0,pig ? 24 : 22,0,8.8,pig ? 21 : 23,9.5);
    leg.geometry = sphere.clone();
    const hip = group(pelvis);
    clovenHoof(foot,6,3,1.07);
    const arm = group(shoulders);
    const elbow = group(arm,0,-19,2);
    if (pig) {
      // Curve one continuous foreleg inward from the shoulder to the hoof.
      const foreleg = oval(arm,skinTone,0,-14,2,12,23,12);
      foreleg.geometry = sphere.clone();
      const points = foreleg.geometry.attributes.position;
      for (let i=0; i<points.count; i++) {
        const y = points.getY(i);
        points.setX(i,points.getX(i)+s*.32*(1-y*y));
        points.setZ(i,points.getZ(i)-.2*y);
      }
      foreleg.geometry.computeVertexNormals();
    } else {
      fleece(arm,0,-11,1,10.6,18,11,51,.145);
      oval(elbow,skinTone,0,-7,1,8,10,8);
    }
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
      const weight = Math.max(0,Math.min(1,(leg.position.y+leg.scale.y*y-6)/32));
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
  const gestures = [
    {name:"tilt", duration:2.2},
    {name:"greet", duration:1.8},
    {name:"yawn", duration:3.2}
  ];
  let gestureIndex = 0;
  let gestureTime = -4 - Math.random()*2;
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
    if (gestureTime >= gestures[gestureIndex].duration) {
      gestureIndex = (gestureIndex+1)%gestures.length;
      gestureTime = -10 - Math.random()*7;
      if (gestureIndex === 0) tiltSide *= -1;
    }
    return envelope(gestureTime,gestures[gestureIndex].duration,.61,.95);
  }

  // Aim the hoof in shoulder space so it follows the moving jaw at every size.
  const target = new T.Vector3(), hoofAxis = new T.Vector3();
  const raised = head.quaternion.clone();
  function coverMouth(arm, elbow, amount) {
    arm.position.x *= 1-(pig ? .18 : .32)*amount;
    arm.position.y += (pig ? 6 : 12)*amount;
    arm.position.z += (pig ? 3 : 7)*amount;
    head.localToWorld(target.copy(mouth.position).add(hoofAxis.set(4,-3,10)));
    shoulders.worldToLocal(target).sub(arm.position);
    const z = (elbow.position.z+3)*arm.scale.z;
    const length = Math.sqrt(target.lengthSq()-z*z);
    arm.scale.y += (length/(14-elbow.position.y)-arm.scale.y)*amount;
    raised.setFromUnitVectors(hoofAxis.set(0,-length,z).normalize(),target.normalize());
    arm.quaternion.slerp(raised,amount);
  }

  function pose(t,progress,amount,still = false) {
    // Keep the pig's vertical growth in step with its cheeks and belly.
    const growth = pig ? progress : progress*(2-progress);
    // Keep facial features close in size while the cheeks fill out above the shoulders.
    const headSize = pig ? .82 : .95;
    const headWidth = .97+.13*progress;
    head.scale.set(headWidth,.98+.05*growth,.97+.11*progress).multiplyScalar(headSize);
    head.position.set(0,(38-3*growth)*headSize,5+11*progress);
    face.morphTargetInfluences[0] = progress;
    // Legs initiate the weight shift. Shoulders, neck and ears settle in turn.
    const {name:gesture,duration} = gestures[gestureIndex];
    const tilting = gesture === "tilt";
    const delayed = delay => amount ? envelope(gestureTime-delay,duration-delay,.57,.95-1.55*delay) : 0;
    const shift = tilting ? tiltSide*amount : 0;
    const lean = tilting ? tiltSide*delayed(.09) : 0;
    const tilt = tilting ? tiltSide*delayed(.19) : 0;
    const greet = gesture === "greet" ? amount : 0;
    const bow = greet ? delayed(.16) : 0;
    const cover = gesture === "yawn" && amount ? envelope(gestureTime,duration,.86,.84) : 0;
    const yawn = cover ? envelope(gestureTime-.38,2.38,.78,.69) : 0;
    const follow = cover ? 0 : delayed(.31);
    smile.scale.x = 1-.48*smooth(yawn*5);
    mouth.visible = yawn > .01;
    smile.visible = yawn < .16;
    mouth.scale.y = Math.max(.01,yawn);
    const phase = t*1.63+.14*Math.sin(t*.76);
    const breath = Math.sin(phase), lift = 1.16*Math.sin(phase-.24);
    // Anchor the torso to the face, allowing for the extra width of the fleece.
    const faceRadius = face.scale.x*head.scale.x;
    const belly = faceRadius*(.88+(pig ? .44 : .31)*progress);
    const width = belly*(1+breath*.009);
    const depth = belly*(.94-.08*progress);
    root.position.y = 6-5*growth;
    shadow.position.y = root.position.y;
    const stance = 15+(belly-31)*.4;
    const settle = 1.8*Math.abs(shift)+4.2*greet;
    pelvis.position.set(-(4+growth)*shift,38-settle,-2.6*greet);
    pelvis.rotation.z = .052*shift;
    spine.rotation.set(.107*bow,.026*Math.sin(t*.87)-.048*lean,.055*lean);
    body.position.y = 29+growth*3+lift*.5;
    const height = 42+growth*(pig ? 9 : 7);
    body.scale.set(width,height+lift*.5-.35*settle,depth+breath*.65);
    shoulders.position.set(0,52+growth*6+lift,0);
    shoulders.rotation.z = .04*lean;
    neck.position.set(0,68+growth*8+lift,0);
    neck.rotation.set(.012+.016*breath+.133*bow-.105*yawn,
      .032*Math.sin(t*1.12)-.033*tilt, .021*Math.sin(t*.82)+.117*tilt);
    fitNeck(progress);
    tail.position.x = width*.97;
    tail.position.y = 11+growth*3+breath;
    if (pig) tail.rotation.z = .14*Math.sin(phase*2)+.28*greet;
    const blink = still || reduced.matches ? 0 : Math.max(envelope(blinkTime,.26,.09,.14),smooth(yawn*1.8),
      greet ? envelope(gestureTime-.47,.68,.16,.21) : 0);
    for (const {s,eye,iris,closed,arm,elbow,ear,foot,hip,leg} of limbs) {
      eye.visible = blink < .82;
      closed.visible = !eye.visible;
      eye.scale.y = (pig ? 1.04 : 1)*(1-.93*blink);
      eye.position.y = (pig ? -3 : -5)-1.9*blink;
      iris.position.set((pig ? -s*1.3 : 0)-.83*tilt,-.65*bow,0);
      // Ears lag the head on the way up and settle after the head straightens.
      const lag = follow-(tilting ? Math.abs(tilt) : bow);
      ear.rotation.z = s*((pig ? -.08 : .69)+.032*Math.sin(phase-.55+s*.13)-.11*greet)
        + (tilting ? tiltSide*.23*lag-.07*tilt : 0);
      ear.rotation.x = .035*Math.sin(phase-.7)+.12*bow+.15*lag-.12*yawn;
      ear.rotation.y = -s*.24;
      // Bring the hooves together in front of the belly at every growth stage.
      const reach = pig ? width*(.72-.10*progress) : width*.72-3*progress*greet;
      const shoulderDepth = pig ? depth*.84-5-3*greet : depth*.76+4*greet;
      arm.position.set(s*reach,0,shoulderDepth);
      arm.rotation.y = 0;
      arm.rotation.z = -s*(.43+.018*breath+(pig ? .25 : .18)*progress*greet)-.10*lean;
      arm.rotation.x = (pig ? -.64 : -.49)-.52*greet+.017*Math.sin(phase-.38)+s*.105*lean;
      elbow.rotation.x = -.32*bow+s*.13*tilt;
      elbow.rotation.z = -.085*tilt;
      arm.scale.setScalar(1+.12*growth);
      if (s === 1 && cover) coverMouth(arm,elbow,cover);
      foot.position.x = hip.position.x = s*stance;
      foot.scale.set(1+.2*growth,1,1+.16*growth);
      const load = greet+Math.max(0,-s*shift)*.65;
      bendLeg(leg,hip,foot,load);
    }
    shadow.scale.set(124+(belly-31)*2.2,19,1);
  }

  function animate(seconds, progress) {
    const amount = reduced.matches ? 0 : advanceGesture(seconds);
    pose(reduced.matches ? 0 : elapsed, progress, amount);
  }
  return { group: scene, animate, still: progress => pose(0,progress,0,true) };
}
