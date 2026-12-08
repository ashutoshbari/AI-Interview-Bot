const fs = require('fs');
const path = require('path');

const frontendRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(frontendRoot, '..');
const dstDir = path.join(frontendRoot, 'public', 'vad');

function findPackageDist(pkgName) {
    const candidates = [
        path.join(frontendRoot, 'node_modules', pkgName, 'dist'),
        path.join(repoRoot, 'node_modules', pkgName, 'dist'),
        path.join(frontendRoot, 'node_modules', '@ricky0123', 'vad-web', 'node_modules', pkgName, 'dist'),
        path.join(repoRoot, 'node_modules', '@ricky0123', 'vad-web', 'node_modules', pkgName, 'dist'),
    ];
    for (const dir of candidates) {
        if (fs.existsSync(dir)) {
            return dir;
        }
    }
    throw new Error(`Unable to locate ${pkgName}/dist in checked node_modules directories: ${candidates.join(', ')}`);
}

fs.mkdirSync(dstDir, { recursive: true });

const vadDist = findPackageDist('@ricky0123/vad-web');
for (const file of ['vad.worklet.bundle.min.js', 'silero_vad_legacy.onnx', 'silero_vad_v5.onnx']) {
    fs.copyFileSync(path.join(vadDist, file), path.join(dstDir, file));
}

const ortDist = findPackageDist('onnxruntime-web');
for (const file of fs.readdirSync(ortDist)) {
    if (file.startsWith('ort-wasm-simd-threaded')) {
        fs.copyFileSync(path.join(ortDist, file), path.join(dstDir, file));
    }
}

console.log(`Prepared Silero VAD assets in ${dstDir} from ${vadDist} and ${ortDist}`);
