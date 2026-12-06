import * as THREE from 'three';
import type { HumanoidRigBones } from './AvatarAnimationController';

export interface StudioEnvironmentHandle {
    group: THREE.Group;
    updateTheme: (isDark: boolean) => void;
    dispose: () => void;
}

export interface PrototypeRigHandle {
    root: THREE.Group;
    bones: HumanoidRigBones;
    jawBone: THREE.Object3D;
    morphMeshes: THREE.Mesh[];
    assetLabel: string;
    dispose: () => void;
}

function createAshvanceWallPlaqueTexture(isDark: boolean): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 768;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const bg = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
        if (isDark) {
            bg.addColorStop(0, 'rgba(15, 23, 42, 0.92)');
            bg.addColorStop(1, 'rgba(30, 27, 75, 0.88)');
        } else {
            bg.addColorStop(0, 'rgba(248, 250, 252, 0.96)');
            bg.addColorStop(1, 'rgba(226, 232, 240, 0.92)');
        }
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.45)' : 'rgba(79, 70, 229, 0.35)';
        ctx.lineWidth = 4;
        ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

        // Brand emblem square
        const badgeGrad = ctx.createLinearGradient(44, 52, 160, 188);
        badgeGrad.addColorStop(0, '#6366f1');
        badgeGrad.addColorStop(1, '#06b6d4');
        ctx.fillStyle = badgeGrad;
        ctx.beginPath();
        ctx.roundRect(44, 56, 128, 128, 24);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.font = '900 72px system-ui, -apple-system, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('A', 108, 124);

        ctx.textAlign = 'left';
        ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
        ctx.font = '800 50px system-ui, -apple-system, sans-serif';
        ctx.fillText('ASHVANCE TECH', 202, 104);

        ctx.fillStyle = isDark ? '#38bdf8' : '#4f46e5';
        ctx.font = '600 24px system-ui, -apple-system, sans-serif';
        ctx.fillText('SMART INTERVIEW AI  •  INNOVATION FOR THE FUTURE', 204, 156);
    }

    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return texture;
}

/**
 * Builds the 3D corporate studio backdrop, executive desk, chair,
 * 3-point lighting rig, and procedural ASHVANCE TECH corporate plaque.
 */
export function createStudioEnvironment(
    scene: THREE.Scene,
    initialDark: boolean
): StudioEnvironmentHandle {
    const group = new THREE.Group();
    const disposables: Array<{ dispose: () => void }> = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
        disposables.push(g);
        return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
        disposables.push(m);
        return m;
    };

    // Lights
    const hemiLight = new THREE.HemisphereLight(0xf1f5f9, 0x1e293b, initialDark ? 1.05 : 1.35);
    const keyLight = new THREE.DirectionalLight(0xfff6ec, initialDark ? 1.5 : 1.75);
    keyLight.position.set(1.25, 1.9, 2.5);

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, initialDark ? 0.78 : 1.0);
    fillLight.position.set(-1.6, 0.9, 2.2);

    const rimLight = new THREE.DirectionalLight(initialDark ? 0x38bdf8 : 0x93c5fd, initialDark ? 0.95 : 0.6);
    rimLight.position.set(-1.0, 1.6, -1.4);

    // Subtle front eye-catchlight so irises never appear flat or lifeless
    const eyeCatchLight = new THREE.PointLight(0xffffff, 0.28, 3.0);
    eyeCatchLight.position.set(0.24, 0.26, 0.92);

    group.add(hemiLight, keyLight, fillLight, rimLight, eyeCatchLight);

    // Full architectural back wall with natural depth (no rectangular card behind head)
    const wallMat = trackMat(
        new THREE.MeshStandardMaterial({
            color: initialDark ? 0x10182b : 0xeef3fa,
            roughness: 0.92,
            metalness: 0.03,
        })
    );
    const backWall = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(8.5, 5.2)), wallMat);
    backWall.position.set(0, 0.2, -1.65);
    backWall.receiveShadow = true;
    group.add(backWall);

    // Architectural warm acoustic wood slats visible on the left side of the room
    const slatMat = trackMat(
        new THREE.MeshStandardMaterial({
            color: initialDark ? 0x3b2820 : 0xa57c5b,
            roughness: 0.74,
            metalness: 0.06,
        })
    );
    const slatGeo = trackGeo(new THREE.BoxGeometry(0.042, 2.8, 0.04));
    for (let i = 0; i < 7; i++) {
        const slat = new THREE.Mesh(slatGeo, slatMat);
        slat.position.set(-0.98 + i * 0.085, 0.15, -1.58);
        group.add(slat);
    }

    // Subtle frosted architectural alcove panel framed cleanly on the right
    const panelMat = trackMat(
        new THREE.MeshStandardMaterial({
            color: initialDark ? 0x16223d : 0xf8fafc,
            roughness: 0.45,
            metalness: 0.08,
        })
    );
    const glassPanel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.15, 1.6, 0.025)), panelMat);
    glassPanel.position.set(0.72, 0.15, -1.59);
    glassPanel.receiveShadow = true;
    group.add(glassPanel);

    // Unclipped 3D ASHVANCE TECH plaque framed inside upper-right wall alcove
    let plaqueTex = createAshvanceWallPlaqueTexture(initialDark);
    const plaqueMat = trackMat(
        new THREE.MeshStandardMaterial({
            map: plaqueTex,
            roughness: 0.35,
            metalness: 0.1,
        })
    );
    const plaqueMesh = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.64, 0.215)), plaqueMat);
    plaqueMesh.position.set(0.47, 0.22, -1.555);
    plaqueMesh.rotation.y = -0.04;
    group.add(plaqueMesh);

    // Executive studio desk surface below forearms
    const deskMat = trackMat(
        new THREE.MeshStandardMaterial({
            color: initialDark ? 0x162038 : 0xdccbb6,
            roughness: 0.56,
            metalness: 0.08,
        })
    );
    const desk = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(3.4, 0.06, 0.95)), deskMat);
    desk.position.set(0, -0.51, 0.14);
    desk.receiveShadow = true;
    group.add(desk);

    // Low lumbar chair back positioned strictly below shoulder line (never behind head)
    const chairMat = trackMat(
        new THREE.MeshStandardMaterial({
            color: initialDark ? 0x131d33 : 0x2b3952,
            roughness: 0.7,
            metalness: 0.15,
        })
    );
    const chairBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.42, 0.3, 0.06)), chairMat);
    chairBack.position.set(0, -0.43, -0.22);
    group.add(chairBack);

    // Subtle background botanical accent tucked softly in far left studio corner
    const potMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x283244, roughness: 0.85 }));
    const leafMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1c4532, roughness: 0.78 }));
    const pot = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.085, 0.068, 0.16, 16)), potMat);
    pot.position.set(-1.12, -0.44, -1.42);
    group.add(pot);
    for (let i = 0; i < 7; i++) {
        const leaf = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.068, 10, 10)), leafMat);
        const angle = (i / 7) * Math.PI * 2;
        leaf.scale.set(0.55, 1.85, 0.25);
        leaf.position.set(-1.12 + Math.cos(angle) * 0.055, -0.27 + (i % 2) * 0.04, -1.42 + Math.sin(angle) * 0.055);
        leaf.rotation.z = Math.cos(angle) * 0.38;
        leaf.rotation.x = Math.sin(angle) * 0.38;
        group.add(leaf);
    }

    scene.add(group);

    const updateTheme = (isDark: boolean) => {
        scene.background = new THREE.Color(isDark ? 0x0b1224 : 0xe9f0fa);
        scene.fog = new THREE.Fog(isDark ? 0x0b1224 : 0xe9f0fa, 2.5, 5.8);

        hemiLight.intensity = isDark ? 1.05 : 1.35;
        keyLight.intensity = isDark ? 1.5 : 1.75;
        fillLight.intensity = isDark ? 0.78 : 1.0;
        rimLight.color.setHex(isDark ? 0x38bdf8 : 0x93c5fd);
        rimLight.intensity = isDark ? 0.95 : 0.6;

        wallMat.color.setHex(isDark ? 0x10182b : 0xeef3fa);
        slatMat.color.setHex(isDark ? 0x3b2820 : 0xa57c5b);
        panelMat.color.setHex(isDark ? 0x16223d : 0xf8fafc);
        deskMat.color.setHex(isDark ? 0x162038 : 0xdccbb6);
        chairMat.color.setHex(isDark ? 0x131d33 : 0x2b3952);

        plaqueTex.dispose();
        plaqueTex = createAshvanceWallPlaqueTexture(isDark);
        plaqueMat.map = plaqueTex;
        plaqueMat.needsUpdate = true;
    };

    updateTheme(initialDark);

    const dispose = () => {
        plaqueTex.dispose();
        for (const item of disposables) {
            item.dispose();
        }
        scene.remove(group);
    };

    return { group, updateTheme, dispose };
}

/**
 * Constructs a procedural lip BufferGeometry with real ARKit/Oculus-compatible
 * Three.js morphTargets (jawOpen, mouthClose, mouthFunnel, mouthPucker,
 * mouthSmileLeft/Right, mouthPressLeft/Right, mouthStretchLeft/Right).
 */
function createMorphableLipsMesh(material: THREE.Material): THREE.Mesh {
    const segs = 32;
    const rows = 4; // cross-section points around lip loop
    const basePositions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];

    // Lip loop parameterization: u in [0, 2PI) wraps around mouth opening
    const computePoint = (
        u: number,
        v: number,
        opts: {
            jawOpen?: number;
            close?: number;
            funnel?: number;
            pucker?: number;
            smile?: number;
            press?: number;
            stretch?: number;
        }
    ): [number, number, number] => {
        const jaw = opts.jawOpen ?? 0;
        const close = opts.close ?? 0;
        const funnel = opts.funnel ?? 0;
        const pucker = opts.pucker ?? 0;
        const smile = opts.smile ?? 0;
        const press = opts.press ?? 0;
        const stretch = opts.stretch ?? 0;

        const cosU = Math.cos(u);
        const sinU = Math.sin(u);
        const isLower = sinU < 0;

        const rx = 0.025 * (1 - pucker * 0.42 - funnel * 0.25 + stretch * 0.28 + smile * 0.2);
        const restGapY = 0.0028 * (1 - close * 0.85 - press * 0.9);
        const openDrop = isLower ? -Math.pow(Math.max(0, -sinU), 0.72) * jaw * 0.026 : Math.pow(Math.max(0, sinU), 0.8) * jaw * 0.004;

        let x = cosU * rx;
        let y = sinU * (restGapY + funnel * 0.009) + openDrop;
        // Cupid's bow slight dip in upper center + smile corner lift
        if (sinU > 0) {
            y += Math.cos(cosU * 2.2) * 0.0014;
        }
        y += Math.pow(Math.abs(cosU), 2.2) * smile * 0.0065;

        // Cross-section thickness & outward forward curvature
        const tubeRadius = 0.0042 * (1 - press * 0.25 + funnel * 0.18);
        const crossAngle = (v / rows) * Math.PI * 2;
        const nY = Math.sin(crossAngle);
        const nZ = Math.cos(crossAngle);

        const curveZ = -Math.pow(Math.abs(cosU), 1.8) * 0.014;
        const forwardPush = (funnel * 0.009 + pucker * 0.011) * (1 - Math.abs(cosU) * 0.35);

        y += nY * tubeRadius;
        const z = nZ * tubeRadius + curveZ + forwardPush;
        return [x, y, z];
    };

    for (let i = 0; i <= segs; i++) {
        const u = (i / segs) * Math.PI * 2;
        for (let j = 0; j <= rows; j++) {
            const [px, py, pz] = computePoint(u, j, {});
            basePositions.push(px, py, pz);
            normals.push(0, Math.sin((j / rows) * Math.PI * 2), Math.cos((j / rows) * Math.PI * 2));
        }
    }

    const stride = rows + 1;
    for (let i = 0; i < segs; i++) {
        for (let j = 0; j < rows; j++) {
            const a = i * stride + j;
            const b = (i + 1) * stride + j;
            const c = (i + 1) * stride + (j + 1);
            const d = i * stride + (j + 1);
            indices.push(a, b, d, b, c, d);
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(basePositions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();

    const buildMorphAttr = (optsFn: (cosU: number) => Parameters<typeof computePoint>[2]): THREE.Float32BufferAttribute => {
        const arr: number[] = [];
        for (let i = 0; i <= segs; i++) {
            const u = (i / segs) * Math.PI * 2;
            const cosU = Math.cos(u);
            for (let j = 0; j <= rows; j++) {
                const [px, py, pz] = computePoint(u, j, optsFn(cosU));
                arr.push(px, py, pz);
            }
        }
        return new THREE.Float32BufferAttribute(arr, 3);
    };

    const morphNames: Array<[string, (cosU: number) => Parameters<typeof computePoint>[2]]> = [
        ['jawOpen', () => ({ jawOpen: 1 })],
        ['mouthClose', () => ({ close: 1 })],
        ['mouthFunnel', () => ({ funnel: 1 })],
        ['mouthPucker', () => ({ pucker: 1 })],
        ['mouthSmileLeft', (cosU) => ({ smile: cosU < 0 ? 1 : 0.25 })],
        ['mouthSmileRight', (cosU) => ({ smile: cosU > 0 ? 1 : 0.25 })],
        ['mouthPressLeft', (cosU) => ({ press: cosU <= 0 ? 1 : 0.4 })],
        ['mouthPressRight', (cosU) => ({ press: cosU >= 0 ? 1 : 0.4 })],
        ['mouthStretchLeft', (cosU) => ({ stretch: cosU <= 0 ? 1 : 0.35 })],
        ['mouthStretchRight', (cosU) => ({ stretch: cosU >= 0 ? 1 : 0.35 })],
    ];

    geometry.morphAttributes.position = morphNames.map(([, fn]) => buildMorphAttr(fn));
    geometry.morphTargetsRelative = false;

    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'Ananya_MouthLips_MorphMesh';
    mesh.morphTargetDictionary = {};
    morphNames.forEach(([name], idx) => {
        mesh.morphTargetDictionary![name] = idx;
    });
    mesh.updateMorphTargets();
    return mesh;
}

/**
 * Builds the fallback 3D Rigged Prototype of Ananya Sharma (South Asian Female Interviewer,
 * navy corporate blazer, white shirt, sculpted anatomical face, real jaw bone + morph-target mouth).
 * Used whenever an external production .vrm / .glb digital-human asset is not mounted.
 */
export function createAnanyaPrototypeRig(): PrototypeRigHandle {
    const disposables: Array<{ dispose: () => void }> = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
        disposables.push(g);
        return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
        disposables.push(m);
        return m;
    };

    // Materials
    const skinMat = trackMat(
        new THREE.MeshStandardMaterial({
            color: 0xc98b68, // Warm South Asian skin tone
            roughness: 0.52,
            metalness: 0.04,
        })
    );
    const blazerMat = trackMat(
        new THREE.MeshStandardMaterial({
            color: 0x14264a, // Corporate navy-blue blazer
            roughness: 0.62,
            metalness: 0.08,
        })
    );
    const shirtMat = trackMat(
        new THREE.MeshStandardMaterial({
            color: 0xf4f7fc, // Formal white blouse/shirt
            roughness: 0.55,
            metalness: 0.02,
        })
    );
    const hairMat = trackMat(
        new THREE.MeshStandardMaterial({
            color: 0x1b120e, // Natural dark brown/black hair
            roughness: 0.48,
            metalness: 0.14,
        })
    );
    const lipMat = trackMat(
        new THREE.MeshStandardMaterial({
            color: 0x9e4b52,
            roughness: 0.36,
            metalness: 0.04,
        })
    );
    const cavityMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x381014, roughness: 0.9 }));
    const teethMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.28 }));
    const tongueMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xc26b6e, roughness: 0.45 }));
    const scleraMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xfafafa, roughness: 0.18 }));
    const irisMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x2b1b12, roughness: 0.12, metalness: 0.1 }));
    const pupilMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.05 }));
    const goldMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xe6c373, roughness: 0.25, metalness: 0.85 }));

    const root = new THREE.Group();
    root.name = 'Ananya_Prototype_Rig';
    root.position.set(0, -0.58, 0.02);

    // ── Lower spine / Torso / Blazer ─────────────────────────────────────────
    const spine = new THREE.Group();
    spine.position.set(0, 0.1, 0);
    root.add(spine);

    const torso = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.145, 0.13, 0.26, 24)), blazerMat);
    torso.position.y = 0.09;
    torso.scale.set(1.25, 1, 0.72);
    spine.add(torso);

    const chest = new THREE.Group();
    chest.position.set(0, 0.22, 0);
    spine.add(chest);

    const chestMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.17, 0.145, 0.22, 24)), blazerMat);
    chestMesh.position.y = 0.1;
    chestMesh.scale.set(1.32, 1, 0.74);
    chest.add(chestMesh);

    // Formal white shirt front & V collar
    const shirtFront = new THREE.Mesh(trackGeo(new THREE.ConeGeometry(0.088, 0.24, 16)), shirtMat);
    shirtFront.position.set(0, 0.11, 0.082);
    shirtFront.rotation.x = Math.PI;
    shirtFront.scale.set(1.0, 1, 0.45);
    chest.add(shirtFront);

    // Blazer lapels
    const lapelGeo = trackGeo(new THREE.BoxGeometry(0.048, 0.21, 0.02));
    const leftLapel = new THREE.Mesh(lapelGeo, blazerMat);
    leftLapel.position.set(-0.068, 0.11, 0.096);
    leftLapel.rotation.z = -0.25;
    leftLapel.rotation.y = 0.25;
    const rightLapel = new THREE.Mesh(lapelGeo, blazerMat);
    rightLapel.position.set(0.068, 0.11, 0.096);
    rightLapel.rotation.z = 0.25;
    rightLapel.rotation.y = -0.25;
    chest.add(leftLapel, rightLapel);

    // Blazer shoulders & articulated arms (seated resting on desk)
    const buildArm = (side: -1 | 1) => {
        const shoulder = new THREE.Group();
        shoulder.position.set(side * 0.21, 0.19, 0);
        chest.add(shoulder);

        const shoulderCap = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.056, 16, 16)), blazerMat);
        shoulder.add(shoulderCap);

        const upperArm = new THREE.Group();
        upperArm.rotation.z = side * -0.18;
        upperArm.rotation.x = -0.18;
        shoulder.add(upperArm);

        const upperMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.048, 0.042, 0.24, 14)), blazerMat);
        upperMesh.position.y = -0.12;
        upperArm.add(upperMesh);

        const forearm = new THREE.Group();
        forearm.position.set(0, -0.24, 0);
        forearm.rotation.x = -1.18;
        forearm.rotation.y = side * 0.22;
        upperArm.add(forearm);

        const foreMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.041, 0.033, 0.22, 14)), blazerMat);
        foreMesh.position.y = -0.11;
        forearm.add(foreMesh);

        const cuff = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.034, 0.032, 0.025, 14)), shirtMat);
        cuff.position.y = -0.21;
        forearm.add(cuff);

        const hand = new THREE.Group();
        hand.position.set(0, -0.24, 0);
        forearm.add(hand);

        const palm = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.032, 12, 12)), skinMat);
        palm.scale.set(0.95, 1.35, 0.58);
        hand.add(palm);

        return { shoulder, upperArm, forearm, hand };
    };

    const leftArm = buildArm(-1);
    const rightArm = buildArm(1);

    // ── Neck & Head ──────────────────────────────────────────────────────────
    const neck = new THREE.Group();
    neck.position.set(0, 0.23, 0.01);
    chest.add(neck);

    const neckMesh = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.046, 0.055, 0.11, 20)), skinMat);
    neckMesh.position.y = 0.04;
    neck.add(neckMesh);

    const head = new THREE.Group();
    head.position.set(0, 0.135, 0.01);
    neck.add(head);

    // Cranium + sculpted facial oval
    const cranium = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.098, 28, 28)), skinMat);
    cranium.scale.set(0.88, 1.08, 0.96);
    cranium.position.set(0, 0.015, 0);
    head.add(cranium);

    // Lower cheek & jawline bridge
    const cheekGeo = trackGeo(new THREE.SphereGeometry(0.072, 22, 20));
    const cheeks = new THREE.Mesh(cheekGeo, skinMat);
    cheeks.scale.set(0.98, 0.85, 0.92);
    cheeks.position.set(0, -0.024, 0.022);
    head.add(cheeks);

    // Articulated Jaw Bone (rotates X on speech visemes)
    const jawBone = new THREE.Group();
    jawBone.name = 'Jaw';
    jawBone.position.set(0, -0.026, 0.02);
    head.add(jawBone);

    const chinMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.046, 20, 18)), skinMat);
    chinMesh.scale.set(0.92, 0.88, 0.95);
    chinMesh.position.set(0, -0.048, 0.032);
    jawBone.add(chinMesh);

    // Lower teeth & tongue attached to jawBone
    const lowerTeeth = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.008, 16, 1, false, -0.9, 1.8)), teethMat);
    lowerTeeth.position.set(0, -0.018, 0.055);
    jawBone.add(lowerTeeth);

    const tongue = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.015, 12, 12)), tongueMat);
    tongue.scale.set(1.05, 0.42, 1.2);
    tongue.position.set(0, -0.022, 0.048);
    jawBone.add(tongue);

    // Mouth cavity & upper teeth fixed to head skull
    const mouthCavity = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.026, 14, 14)), cavityMat);
    mouthCavity.scale.set(1.05, 0.72, 0.65);
    mouthCavity.position.set(0, -0.038, 0.068);
    head.add(mouthCavity);

    const upperTeeth = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.009, 16, 1, false, -0.9, 1.8)), teethMat);
    upperTeeth.position.set(0, -0.034, 0.072);
    head.add(upperTeeth);

    // Morph-target animated lips positioned right over oral opening
    const lipsMesh = createMorphableLipsMesh(lipMat);
    disposables.push(lipsMesh.geometry);
    lipsMesh.position.set(0, -0.038, 0.088);
    head.add(lipsMesh);

    // Nose
    const noseBridge = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.0085, 0.028, 8, 12)), skinMat);
    noseBridge.position.set(0, -0.002, 0.092);
    noseBridge.rotation.x = -0.22;
    head.add(noseBridge);

    const noseTip = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.0115, 14, 14)), skinMat);
    noseTip.scale.set(1.08, 0.85, 1.0);
    noseTip.position.set(0, -0.015, 0.097);
    head.add(noseTip);

    // Eyes, eyelids & eyebrows
    const buildEye = (side: -1 | 1) => {
        const socket = new THREE.Group();
        socket.position.set(side * 0.032, 0.018, 0.079);
        head.add(socket);

        const eyeball = new THREE.Group();
        socket.add(eyeball);

        const sclera = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.0135, 18, 18)), scleraMat);
        eyeball.add(sclera);

        const iris = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.0074, 16, 16)), irisMat);
        iris.position.set(0, 0, 0.0085);
        iris.scale.set(1, 1, 0.5);
        eyeball.add(iris);

        const pupil = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.0038, 12, 12)), pupilMat);
        pupil.position.set(0, 0, 0.0108);
        pupil.scale.set(1, 1, 0.45);
        eyeball.add(pupil);

        // Eyelid blink shell
        const eyelid = new THREE.Mesh(
            trackGeo(new THREE.SphereGeometry(0.0148, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.56)),
            skinMat
        );
        eyelid.position.set(0, 0.003, 0);
        eyelid.scale.y = 0.08;
        socket.add(eyelid);

        // Eyebrow
        const brow = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.003, 0.024, 6, 10)), hairMat);
        brow.rotation.z = Math.PI / 2 + side * -0.1;
        brow.position.set(side * 0.032, 0.039, 0.085);
        head.add(brow);

        return { eyeball, eyelid, brow };
    };

    const leftEyeRig = buildEye(-1);
    const rightEyeRig = buildEye(1);

    // Ears + Gold/Pearl stud earrings
    [-1, 1].forEach((side) => {
        const ear = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.017, 12, 12)), skinMat);
        ear.scale.set(0.45, 1.15, 0.75);
        ear.position.set(side * 0.087, 0.004, -0.002);
        head.add(ear);

        const stud = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.0042, 10, 10)), goldMat);
        stud.position.set(side * 0.089, -0.012, 0.002);
        head.add(stud);
    });

    // Styled corporate hair (side-parted layered silhouette clear of face)
    const hairCrown = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.104, 24, 24)), hairMat);
    hairCrown.scale.set(0.94, 1.07, 1.03);
    hairCrown.position.set(0, 0.028, -0.015);
    head.add(hairCrown);

    const hairBack = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.095, 0.115, 0.25, 22)), hairMat);
    hairBack.scale.set(0.95, 1, 0.65);
    hairBack.position.set(0, -0.065, -0.056);
    head.add(hairBack);

    [-1, 1].forEach((side) => {
        const sideLock = new THREE.Mesh(trackGeo(new THREE.CapsuleGeometry(0.032, 0.16, 10, 14)), hairMat);
        sideLock.position.set(side * 0.084, -0.045, -0.022);
        sideLock.rotation.z = side * -0.14;
        head.add(sideLock);
    });

    const bones: HumanoidRigBones = {
        spine,
        chest,
        neck,
        head,
        leftShoulder: leftArm.shoulder,
        rightShoulder: rightArm.shoulder,
        leftUpperArm: leftArm.upperArm,
        rightUpperArm: rightArm.upperArm,
        leftForearm: leftArm.forearm,
        rightForearm: rightArm.forearm,
        leftHand: leftArm.hand,
        rightHand: rightArm.hand,
        leftEye: leftEyeRig.eyeball,
        rightEye: rightEyeRig.eyeball,
        leftEyelid: leftEyeRig.eyelid,
        rightEyelid: rightEyeRig.eyelid,
        leftBrow: leftEyeRig.brow,
        rightBrow: rightEyeRig.brow,
    };

    const dispose = () => {
        for (const item of disposables) {
            item.dispose();
        }
    };

    return {
        root,
        bones,
        jawBone,
        morphMeshes: [lipsMesh],
        assetLabel: '3D Rigged Prototype (GLTF/VRM Ready)',
        dispose,
    };
}
