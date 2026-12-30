//this GLB contains two untransformed, indexed parts of the same foil logo
async function loadBalloon() {
    const foil = new Image();
    foil.src = './image/foil.png';
    const [response] = await Promise.all([fetch('./image/logoBalloon.glb'), foil.decode()]);
    if (!response.ok) throw new Error('Balloon model unavailable');
    const buffer = await response.arrayBuffer();
    const length = new DataView(buffer).getUint32(12, true);
    const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, length)));
    const binary = 28 + length;

    function read(id) {
        const accessor = gltf.accessors[id];
        const view = gltf.bufferViews[accessor.bufferView];
        const offset = binary + (view.byteOffset || 0) + (accessor.byteOffset || 0);
        return accessor.type === 'SCALAR'
            ? new Uint16Array(buffer, offset, accessor.count)
            : new Float32Array(buffer, offset, accessor.count * 3);
    }

    const parts = gltf.meshes.map(({ primitives: [part] }) => ({
        positions: read(part.attributes.POSITION),
        normals: read(part.attributes.NORMAL),
        indices: read(part.indices)
    }));
    return { foil, parts };
}

function balloonRenderer(gl, { foil, parts }) {
    const { canvas } = gl;
    const program = gl.createProgram();
    function attach(type, source) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        gl.deleteShader(shader);
    }
    attach(gl.VERTEX_SHADER, `
        attribute vec3 position, normal;
        uniform mat3 rotation;
        varying mediump vec3 surface;
        void main() {
            vec3 p = rotation * position;
            surface = rotation * normal;
            gl_Position = vec4(p.xy * .78, -p.z * .6, 1.0 - .13 * p.z);
        }
    `);
    //sample a studio-lit material capture using the rotated, interpolated normals
    attach(gl.FRAGMENT_SHADER, `
        precision mediump float;
        varying mediump vec3 surface;
        uniform sampler2D foil;
        void main() {
            vec2 uv = .5 + normalize(surface).xy * vec2(.499, -.499);
            gl_FragColor = texture2D(foil, uv);
        }
    `);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        return null;
    }
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, foil);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const rotation = gl.getUniformLocation(program, 'rotation');
    const matrix = new Float32Array(9);
    const pos = gl.getAttribLocation(program, 'position');
    const normal = gl.getAttribLocation(program, 'normal');
    gl.enableVertexAttribArray(pos);
    gl.enableVertexAttribArray(normal);

    function upload(data, target = gl.ARRAY_BUFFER) {
        const buffer = gl.createBuffer();
        gl.bindBuffer(target, buffer);
        gl.bufferData(target, data, gl.STATIC_DRAW);
        return buffer;
    }
    const meshes = parts.map(part => ({
        positions: upload(part.positions),
        normals: upload(part.normals),
        indices: upload(part.indices, gl.ELEMENT_ARRAY_BUFFER),
        count: part.indices.length
    }));
    return (pitch, yaw, roll, size) => {
        if (canvas.width !== size || canvas.height !== size) {
            canvas.width = canvas.height = size;
            gl.viewport(0, 0, size, size);
        }
        const cx = Math.cos(pitch), cy = Math.cos(yaw), cz = Math.cos(roll);
        const sx = Math.sin(pitch), sy = Math.sin(yaw), sz = Math.sin(roll);
        matrix[0] = cz * cy;
        matrix[1] = sz * cy;
        matrix[2] = -sy;
        matrix[3] = cz * sy * sx - sz * cx;
        matrix[4] = sz * sy * sx + cz * cx;
        matrix[5] = cy * sx;
        matrix[6] = cz * sy * cx + sz * sx;
        matrix[7] = sz * sy * cx - cz * sx;
        matrix[8] = cy * cx;
        gl.uniformMatrix3fv(rotation, false, matrix);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        for (const mesh of meshes) {
            gl.bindBuffer(gl.ARRAY_BUFFER, mesh.positions);
            gl.vertexAttribPointer(pos, 3, gl.FLOAT, false, 0, 0);
            gl.bindBuffer(gl.ARRAY_BUFFER, mesh.normals);
            gl.vertexAttribPointer(normal, 3, gl.FLOAT, false, 0, 0);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indices);
            gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
        }
    };
}

function createBalloons(elements, reduced) {
    const items = elements.map(element => ({
        canvas: element.querySelector('canvas'), x: 0, y: 0, draw: null
    }));
    let pointer = null;
    let visible = false;
    let frame = 0, last = 0, clock = 0;
    let size = 0, boxes = null;

    function tick(now) {
        frame = 0;
        const still = reduced.matches;
        const dt = Math.min(64, now - last);
        last = now;
        if (!still) clock += dt / 1000;
        const lag = still ? 1 : 1 - Math.exp(-dt / 145);
        if (!size) {
            const scale = Math.max(1.5, Math.min(2.5, window.devicePixelRatio));
            size = Math.min(850, Math.round(elements[0].clientWidth * scale));
        }
        //only the inner canvas floats. Its container moves on scroll or resize
        if (pointer && !still && !boxes) boxes = elements.map(element => element.getBoundingClientRect());
        items.forEach((item, i) => {
            const { canvas, draw } = item;
            let targetX = 0, targetY = 0;
            if (pointer && !still) {
                const { left, top, width, height } = boxes[i];
                const dx = pointer.x - left - width / 2;
                const dy = pointer.y - top - height / 2;
                const distance = Math.hypot(dx, dy) / Math.min(450, width * 1.4);
                const weight = Math.max(0, 1 - distance * distance) ** 2;
                targetX = weight * dx / width;
                targetY = weight * dy / height;
            }
            item.x += (targetX - item.x) * lag;
            item.y += (targetY - item.y) * lag;

            const t = clock * (i ? .93 : 1) + i * 2.35;
            const x = still ? 0 : 1.3 * Math.sin(t * .86) + item.x * 13;
            const y = still ? 0 : 3.2 * Math.sin(t * 1.39) + item.y * 13;
            const pitch = (i ? -.1 : .09) + .08 * Math.sin(t) + item.y * .68;
            const yaw = (i ? -.24 : .22) + .1 * Math.cos(t * .9) + item.x * .72;
            const roll = (i ? -.17 : .14) + .065 * Math.sin(t * 1.1) - item.x * .16;
            canvas.style.translate = `${x}% ${y}%`;
            if (draw) {
                draw(pitch, yaw, roll, size);
                if (!canvas.classList.contains('live')) {
                    canvas.classList.add('live');
                    canvas.style.transform = '';
                }
            } else {
                canvas.style.transform = `perspective(900px) rotateZ(${-roll}rad) rotateY(${yaw}rad) rotateX(${pitch}rad)`;
            }
        });
        if (!still) frame = requestAnimationFrame(tick);
    }

    function refresh() {
        cancelAnimationFrame(frame);
        size = 0;
        boxes = null;
        if (visible && !document.hidden) frame = requestAnimationFrame(tick);
    }
    window.addEventListener('pointermove', event => {
        if (event.pointerType === 'mouse') pointer = { x: event.clientX, y: event.clientY };
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { pointer = null; });
    window.addEventListener('blur', () => { pointer = null; });
    document.addEventListener('visibilitychange', refresh);
    reduced.addEventListener('change', refresh);
    window.addEventListener('resize', refresh);

    async function prepareModel() {
        const contexts = items.map(({ canvas }) => canvas.getContext('webgl', { alpha: true, antialias: true }));
        if (!contexts.some(Boolean)) return;
        const model = await loadBalloon();
        items.forEach((item, i) => {
            const gl = contexts[i];
            if (!gl) return;
            const setup = () => {
                item.draw = balloonRenderer(gl, model);
                refresh();
            };
            item.canvas.addEventListener('webglcontextlost', event => {
                event.preventDefault();
                item.draw = null;
                item.canvas.classList.remove('live');
            });
            item.canvas.addEventListener('webglcontextrestored', setup);
            setup();
        });
    }

    //start loading on the first scroll, before the balloons enter the viewport
    if (location.protocol !== 'file:') {
        const prepare = () => prepareModel().catch(() => {
            //keep the interactive CSS fallback
        });
        if (window.scrollY) prepare();
        else window.addEventListener('scroll', prepare, { once: true, passive: true });
    }
    return active => {
        boxes = null;
        if (visible === active) return;
        visible = active;
        refresh();
    };
}
