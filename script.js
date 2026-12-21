(() => {
    'use strict';

    const byId = id => document.getElementById(id);
    const button = document.querySelector('.launch');
    const hint = byId('hint');
    const destination = button.href;
    const openSite = byId('openSite');
    const light = document.querySelector('.hotspot');
    const echo = document.querySelector('.echo');
    const shell = byId('shell');
    const transition = byId('transition');
    const emblem = byId('emblem');
    const home = emblem.parentNode;
    const mark = byId('sphere');
    const surface = byId('surface');
    const meridians = byId('longitude');
    const parallels = byId('latitude');
    const label = byId('label');
    const argument = byId('argument');
    const bracket = byId('rightBracket');
    const result = byId('result');
    const glyphs = Array.from(argument.children);
    const baseline = Number(argument.getAttribute('y'));
    const reduced = matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');

    //times are in milliseconds. The wordmark pauses while the panels change places
    const holdLength = 840;
    const wordLength = 1560;
    const animationLength = wordLength + holdLength;
    const transitionLength = 720;
    const lead = 0.0008; //match the growth rate on both sides of the transition
    const wordTime = time => time - Math.min(holdLength, Math.max(0, time - 700));

    const pointer = { x: 500, y: 112, tx: 500, ty: 112 };
    let over = false;
    let focused = false;
    let spread = 0;
    let angle = 0;
    let frame = 0;
    let last = 0;
    let started = null;
    let exitStart = null;
    let lens = null;
    let departing = false;
    let recovery = 0;

    const clamp = value => Math.min(1, Math.max(0, value));
    const mix = (a, b, k) => a + (b - a) * k;
    const move = (node, transform) => node.setAttribute('transform', transform);
    const translate = (x, y = 0) => `translate(${x} ${y})`;

    function smooth(a, b, time) {
        const v = clamp((time - a) / (b - a));
        return v * v * (3 - 2 * v);
    }

    //the icon and the full-screen transition share one wireframe
    const iconRadius = 45;
    //control point distance for a quarter circle, projected with the meridian
    const quarterArc = 4 / 3 * Math.tan(Math.PI / 8);
    const rings = [-0.5, 0, 0.5].map(fraction => {
        const y = iconRadius * fraction;
        return { y, r: Math.sqrt(iconRadius * iconRadius - y * y) };
    });

    function project(turn, tilt) {
        const sin = Math.sin(tilt);
        const cos = Math.cos(tilt);
        const top = iconRadius * cos;
        let lines = '';
        for (let i = 0; i < 4; i++) {
            const x = iconRadius * Math.cos((turn + i * Math.PI / 4) % Math.PI);
            const bend = sin * Math.sqrt(Math.max(0, iconRadius * iconRadius - x * x));
            const handle = quarterArc * x;
            const rise = quarterArc * bend;
            lines += `M0 ${-top}C${handle} ${rise - top} ${x} ${bend - quarterArc * top} ${x} ${bend}` +
                `S${handle} ${rise + top} 0 ${top}`;
        }
        meridians.setAttribute('d', lines);

        let circles = '';
        const sweep = sin > 0 ? 0 : 1;
        for (const { y, r } of rings) {
            const cy = y * cos;
            circles += `M${-r} ${cy} A${r} ${Math.abs(r * sin)} 0 0 ${sweep} ${r} ${cy}`;
        }
        parallels.setAttribute('d', circles);
    }

    //six latitude bands and a segmented outline rotate about the same axis
    const rad = Math.PI / 180;
    const step = 30 * rad;
    const fullTurn = 2 * Math.PI;
    const shellRadius = 400;
    const coord = (x, y) => `${(shellRadius * x).toFixed(2)} ${(shellRadius * y).toFixed(2)}`;
    const polar = a => coord(Math.cos(a), Math.sin(a));
    const bands = [3, -2, 2, -2, 2, -3, 3].map((shift, row) => ({
        shift,
        rim: row === 6,
        lat: (row - 2.5) * step,
        delay: (row % 3) * 18,
        panels: []
    }));

    //project the endpoint tangents of a circular arc as a cubic Bezier curve
    function arc(a, b, xx, xy, yx, yy, cy = 0) {
        if (b - a < 1e-7) return '';

        const k = 4 / 3 * Math.tan((b - a) / 4);
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const cb = Math.cos(b);
        const sb = Math.sin(b);
        const x0 = xx * ca + yx * sa;
        const y0 = cy + xy * ca + yy * sa;
        const x1 = xx * cb + yx * sb;
        const y1 = cy + xy * cb + yy * sb;
        const c1 = coord(x0 + k * (yx * ca - xx * sa), y0 + k * (yy * ca - xy * sa));
        const c2 = coord(x1 - k * (yx * cb - xx * sb), y1 - k * (yy * cb - xy * sb));
        return `M${coord(x0, y0)}C${c1} ${c2} ${coord(x1, y1)}`;
    }

    //each row shares its tilt and horizon limits across all twelve curved panels
    function prepareBands(gap) {
        const pitch = (13 + 11 * gap) * rad;
        const cp = Math.cos(pitch);
        const sp = Math.sin(pitch);
        const half = (15 - 4.3 * gap) * rad;

        for (const band of bands) {
            if (band.rim) {
                band.half = 0.5 * step * (1 - 0.32 * gap);
                continue;
            }
            band.half = half;
            band.cp = cp;
            band.sp = sp;
            band.sinLat = Math.sin(band.lat);
            band.cosLat = Math.cos(band.lat);
            band.edges = [];
            for (let j = -1; j <= 1; j++) {
                const v = band.lat + j * half;
                const r = Math.cos(v);
                const h = Math.sin(v);
                const limit = r < 1e-7 ? 1 : -h * sp / (r * cp);
                const span = limit >= 1 ? 0 : Math.acos(Math.max(-1, limit));
                band.edges.push({ offset: j * half, r, h, span });
            }
        }
    }

    function projectPanel(panel, band, swap) {
        const { shift, rim, lat, half, cp, sp } = band;
        const lon = (panel.col + 0.5 + shift * swap) * step;
        if (rim) {
            return `M${polar(lon - half)}A400 400 0 0 1 ${polar(lon + half)}`;
        }

        const mid = lon - Math.PI;
        const left = mid - half;
        const right = mid + half;
        panel.depth = band.sinLat * sp + band.cosLat * Math.cos(mid) * cp;

        let path = '';
        for (const { offset, r, h, span } of band.edges) {
            //clip each meridian at the visible horizon of the tilted sphere
            const u = mid + offset;
            const cu = Math.cos(u);
            const south = Math.max(lat - half, Math.atan2(-cu * cp, sp));
            path += arc(south, lat + half, Math.sin(u), -cu * sp, 0, cp);

            //follow the parallel around the sphere, including longitude wraparound
            if (!span) continue;
            const first = Math.ceil((left - span) / fullTurn);
            const last = Math.floor((right + span) / fullTurn);
            for (let i = first; i <= last; i++) {
                const a = Math.max(left, i * fullTurn - span);
                const b = Math.min(right, i * fullTurn + span);
                path += arc(a, b, 0, -r * sp, r, 0, h * cp);
            }
        }
        return path;
    }

    let radius = 0;
    let pen = 0;
    let previousGap = 0;
    let assembledAt = 0;

    function buildShell() {
        prepareBands(0);
        const nodes = document.createDocumentFragment();
        for (const band of bands) {
            const { rim, shift } = band;
            for (let col = 0; col < 12; col++) {
                const node = document.createElementNS(shell.namespaceURI, 'path');
                const slot = (col + shift + 12) % 12;
                const guide = rim ? col % 6 === 2 : col === (shift < 0 ? 7 : 4);
                const panel = { node, col, slot, guide };
                panel.home = projectPanel(panel, band, 0);
                panel.path = panel.home;
                node.setAttribute('d', panel.home);
                nodes.appendChild(node);
                band.panels.push(panel);
            }
        }
        shell.appendChild(nodes);
    }

    function sizeShell() {
        const unit = 1000 / Math.max(1, button.getBoundingClientRect().width);
        const viewport = Math.max(1, Math.min(innerWidth, innerHeight));
        radius = Math.min(468, viewport * unit * 0.37);
        if (!bands[0].panels.length) buildShell();

        pen = Math.max(0.95, Math.min(1.45, radius / unit * 0.0042)) * unit * shellRadius / radius;
        shell.setAttribute('stroke-width', pen);
        for (const band of bands) {
            for (const { node, guide } of band.panels) {
                if (band.rim) node.setAttribute('stroke-width', pen * 1.32);
                else if (guide) node.removeAttribute('stroke-width');
            }
        }
    }

    function assemble(t) {
        //fade the wireframe while its edges are still visible above and below the button
        const visibility = smooth(0, 510, t) * (1 - smooth(1550, 2220, t));
        echo.style.opacity = 0.52 * visibility;
        if (!visibility) return;

        const enter = smooth(0, 480, t);
        const release = smooth(1590, 2320, t);
        const gap = smooth(335, 650, t) - smooth(1370, 1780, t);
        const roll = -46 + 18 * enter + 14 * smooth(0, 2220, t) + 7 * release;
        const extent = mix(100, radius * (1 + 0.14 * gap), enter * (1 - release));
        move(shell, `scale(${extent / shellRadius}) rotate(${roll})`);

        //reuse the exact closed paths at each end so no seams remain after the swap
        const phase = gap ? -1 : t < 1370 ? 0 : 1;
        if (phase >= 0 && phase === assembledAt) return;
        assembledAt = phase;
        if (gap && gap !== previousGap) prepareBands(gap);
        previousGap = gap;
        const shading = smooth(0.08, 0.94, gap);
        for (const band of bands) {
            const { panels, delay, rim } = band;
            const swap = smooth(650 + delay, 1310 + delay, t);
            for (const panel of panels) {
                const { node, slot, guide } = panel;
                const target = swap === 1 ? panels[slot] : panel;
                const path = gap ? projectPanel(panel, band, swap) : target.home;
                if (path !== panel.path) {
                    node.setAttribute('d', path);
                    panel.path = path;
                }
                if (gap && !rim) {
                    const visibility = 0.31 + 0.69 * smooth(-0.13, 0.68, panel.depth);
                    node.setAttribute('opacity', mix(1, visibility, shading));
                } else if (!rim) {
                    node.removeAttribute('opacity');
                }
                if (guide) {
                    node.setAttribute('stroke-width', pen * ((rim ? 1.32 : 1) + 0.88 * gap));
                }
            }
        }
    }

    //only the argument folds away. Its letter positions are independent of the pointer
    let lastGlyphTime = -1;

    function animateGlyphs(t) {
        //all letters remain hidden until the return animation begins
        const hiddenAt = 150 + 12 * (glyphs.length - 1);
        if (t >= hiddenAt && t <= 1280) t = hiddenAt;
        if (t === lastGlyphTime) return;
        lastGlyphTime = t;
        glyphs.forEach((glyph, i) => {
            const up = smooth(12 * i, 150 + 12 * i, t);
            const back = smooth(1280 + 13 * i, 1450 + 13 * i, t);
            const offset = up < 1 ? -87 * up : 87 * (1 - back);
            glyph.setAttribute('y', baseline + offset);
            glyph.setAttribute('opacity', 1 - up + back);
        });
    }

    function compose(t) {
        const fold = smooth(220, 610, t) - smooth(975, 1365, t);
        const u = clamp((t - 1210) / (wordLength - 1210));
        const returning = u * u * (3 - 2 * u) - lead * (wordLength - 1210) * u * u * (1 - u);
        const swap = smooth(30, 310, t) - returning;
        const show = smooth(365, 670, t) - smooth(935, 1190, t);
        const open = 11 * spread * (1 - fold);
        const twist = -18 + (pointer.y - 112) * 0.055 * spread + show * 18;

        move(label, translate(128 + 93 * fold - open));
        move(bracket, translate(-320 * fold + open * 2));
        move(argument, translate(open));
        move(emblem, translate(48 - open, 37) + ` rotate(${twist}) scale(${1 - swap})`);
        emblem.setAttribute('opacity', 1 - swap);
        move(result, translate(668 - 160 * fold + open, 37) + ` rotate(${twist}) scale(${show})`);
        result.setAttribute('opacity', show);
        animateGlyphs(t);
    }

    function start() {
        if (frame || reduced.matches || exitStart !== null || departing) return;
        last = performance.now();
        frame = requestAnimationFrame(draw);
    }

    function draw(now) {
        frame = 0;
        if (exitStart !== null) {
            exitFrame(now);
            return;
        }

        const dt = Math.max(0, Math.min(50, now - last));
        last = now;
        const target = over || focused ? 1 : 0;
        spread += (target - spread) * (1 - Math.exp(-dt / 80));
        if (Math.abs(target - spread) < 0.001) spread = target;
        const follow = 1 - Math.exp(-dt / 65);
        pointer.x += (pointer.tx - pointer.x) * follow;
        pointer.y += (pointer.ty - pointer.y) * follow;
        light.setAttribute('cx', pointer.x);
        light.setAttribute('cy', pointer.y);

        const elapsed = started === null ? 0 : Math.max(0, now - started);
        const t = wordTime(Math.min(elapsed, animationLength));
        const spin = smooth(195, 550, t) - smooth(900, 1370, t);
        const handoff = smooth(1140, 1510, t);
        const speed = 0.00053 * spread + 0.0025 * spin + 0.00115 * handoff;
        const tilt = 0.11 * spread + 0.16 * spin + 0.05 * handoff;
        angle += dt * speed;
        project(angle, tilt);
        compose(t);
        if (started !== null) assemble(elapsed);

        if (elapsed >= animationLength) {
            beginExit(now, speed, tilt);
        } else if (spread || target || started !== null) {
            frame = requestAnimationFrame(draw);
        }
    }

    //continue with the same SVG element in screen coordinates to avoid a visual jump
    function beginExit(now, speed, tilt) {
        const m = emblem.getScreenCTM();
        if (!m) {
            finish();
            return;
        }

        exitStart = now;
        lens = { m, angle, speed, tilt, w: innerWidth, h: innerHeight };
        button.classList.add('in-flight');
        transition.appendChild(emblem);
        exitFrame(now);
    }

    function exitFrame(now) {
        const p = clamp((now - exitStart) / transitionLength);
        const { m, w, h } = lens;
        const progress = smooth(0, 1, p);
        const moveIn = progress * (0.55 + 0.45 * smooth(0.1, 0.85, p));
        const x = m.e * innerWidth / w * (1 - moveIn) + innerWidth / 2 * moveIn;
        const y = m.f * innerHeight / h * (1 - moveIn) + innerHeight / 2 * moveIn;
        const cover = Math.hypot(innerWidth, innerHeight) * 0.58;
        const initialRadius = iconRadius * Math.hypot(m.a, m.b);

        //interpolate in log space so the zoom starts at the speed of the returning icon
        const zoom = Math.exp(
            Math.log(cover / initialRadius) * progress + lead * transitionLength * p * (1 - p) * (1 - p)
        );
        const turn = lens.angle + lens.speed * transitionLength * p + 0.75 * progress;
        project(turn, lens.tilt + 0.13 * progress);
        const matrix = [m.a, m.b, m.c, m.d, x, y].join(' ');
        move(emblem, `matrix(${matrix}) rotate(${20 * progress}) scale(${zoom})`);

        const weight = Math.pow(zoom, -0.81);
        mark.setAttribute('stroke-width', 3.7 * weight);
        parallels.setAttribute('stroke-width', 3.4 * weight);
        const bright = smooth(0.125, 0.5, p);
        mark.style.stroke = `color-mix(in srgb, var(--black), var(--accent) ${bright * 100}%)`;
        surface.setAttribute('fill-opacity', smooth(0.08, 0.38, p));
        transition.style.opacity = 1 - smooth(0.46, 1, p);

        if (p < 0.41) {
            const drift = smooth(0, 0.54, p);
            const shift = x - m.e + initialRadius * (zoom - 1) + (innerWidth / 2 - m.e) * 0.08 * drift;
            button.style.transform = `translateX(${shift}px) scale(${1 + drift * 0.08})`;
        }
        button.style.opacity = 1 - smooth(0.02, 0.41, p);
        frame = requestAnimationFrame(p < 1 ? draw : finish);
    }

    function finish() {
        if (departing) return;
        if (!openSite.checked) {
            reset();
            if (!reduced.matches) {
                button.animate(
                    [{ opacity: 0, transform: 'scale(.97)' }, { opacity: 1, transform: 'none' }],
                    { duration: 380, easing: 'cubic-bezier(.22, 1, .36, 1)' }
                );
            }
            return;
        }
        departing = true;
        cancelAnimationFrame(frame);
        frame = 0;
        recovery = setTimeout(reset, 4500);
        window.location.assign(destination);
    }

    function reset() {
        cancelAnimationFrame(frame);
        clearTimeout(recovery);
        frame = spread = angle = recovery = 0;
        started = exitStart = lens = null;
        departing = false;
        leave();
        openSite.disabled = false;
        document.body.classList.remove('playing');
        transition.style.opacity = 0;
        echo.style.opacity = 0;
        home.insertBefore(emblem, label);
        button.classList.remove('in-flight');
        button.style.removeProperty('transform');
        button.style.removeProperty('opacity');
        mark.style.removeProperty('stroke');
        mark.setAttribute('stroke-width', 3.7);
        parallels.setAttribute('stroke-width', 3.4);
        surface.setAttribute('fill-opacity', 0);
        compose(0);
        project(0, 0);
        focused = button.matches(':focus-visible');
        over = matchMedia('(hover: hover)').matches && button.matches(':hover');
        button.classList.toggle('near', over);
        if (focused || over) start();
    }

    function hintWords(line) {
        return Array.from(line.querySelectorAll('.word'))
            .filter(word => word.getClientRects().length)
            .map(word => {
                const { opacity, transform } = getComputedStyle(word);
                return { word, from: { opacity: Number(opacity), transform } };
            });
    }

    function switchHint(animate) {
        const previous = byId(openSite.checked ? 'previewHint' : 'visitHint');
        const next = byId(openSite.checked ? 'visitHint' : 'previewHint');

        //snapshot interrupted words before cancelling, so a quick reversal never flashes a full line
        const leaving = animate ? hintWords(previous).filter(({ from }) => from.opacity > 0) : [];
        const entering = animate ? hintWords(next) : [];
        hint.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
        previous.setAttribute('aria-hidden', 'true');
        next.setAttribute('aria-hidden', 'false');

        const stagger = 18;
        const exitDuration = 140;
        const enterAt = leaving.length ? exitDuration + (leaving.length - 1) * stagger : 0;
        leaving.forEach(({ word, from }, i) => {
            word.animate([from, { opacity: 0, transform: 'translateY(-.65em)' }], {
                duration: exitDuration, delay: i * stagger, easing: 'ease-in', fill: 'backwards'
            });
        });
        entering.forEach(({ word, from }, i) => {
            const start = from.opacity ? from : { opacity: 0, transform: 'translateY(.65em)' };
            word.animate([start, { opacity: 1, transform: 'none' }], {
                duration: 210, delay: enterAt + i * stagger, easing: 'cubic-bezier(.2, .75, .25, 1)', fill: 'backwards'
            });
        });
    }

    function syncMode(animate = false) {
        //remove link behavior in preview mode, including middle-click and modified clicks
        for (const action of [button, hint]) {
            if (openSite.checked) {
                action.href = destination;
                action.removeAttribute('role');
            } else {
                action.removeAttribute('href');
                action.setAttribute('role', 'button');
            }
        }
        switchHint(animate && !reduced.matches);
    }

    function aim(event) {
        const box = button.getBoundingClientRect();
        pointer.tx = clamp((event.clientX - box.left) / box.width) * 1000;
        pointer.ty = clamp((event.clientY - box.top) / box.height) * 224;
    }

    function leave() {
        if (exitStart !== null) return;
        button.classList.remove('near', 'held');
        over = false;
    }

    function blur() {
        focused = false;
        leave();
    }

    button.addEventListener('pointerenter', event => {
        if (exitStart !== null || event.pointerType === 'touch' || reduced.matches) return;
        aim(event);
        pointer.x = pointer.tx;
        pointer.y = pointer.ty;
        over = true;
        button.classList.add('near');
        start();
    });

    button.addEventListener('pointermove', event => {
        if (over && exitStart === null && event.pointerType !== 'touch') aim(event);
    });
    button.addEventListener('pointerleave', leave);
    button.addEventListener('pointercancel', leave);
    button.addEventListener('pointerdown', event => {
        if (event.button === 0) button.classList.add('held');
    });
    button.addEventListener('pointerup', () => button.classList.remove('held'));

    button.addEventListener('focus', () => {
        focused = button.matches(':focus-visible');
        start();
    });
    button.addEventListener('blur', blur);
    window.addEventListener('blur', blur);

    button.addEventListener('keydown', event => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        if (event.key === ' ' || event.repeat) event.preventDefault();
        if (!event.repeat) button.classList.add('held');
        if (event.key === 'Enter' && !event.repeat && !openSite.checked) button.click();
    });
    button.addEventListener('keyup', event => {
        button.classList.remove('held');
        if (event.key === ' ') button.click();
    });

    function activate(event) {
        if (event.defaultPrevented || event.button !== 0) return;
        if (openSite.checked && (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey)) return;
        if (reduced.matches) {
            if (!openSite.checked) button.animate([{ opacity: .65 }, { opacity: 1 }], 280);
            return;
        }

        event.preventDefault();
        if (started !== null || departing) return;
        openSite.disabled = true;
        document.body.classList.add('playing');
        if (window.scrollY) window.scrollTo({ top: 0, behavior: 'instant' });
        if (openSite.checked && !document.querySelector('link[rel="preconnect"]')) {
            const connection = document.createElement('link');
            connection.rel = 'preconnect';
            connection.href = button.origin;
            document.head.append(connection);
        }
        sizeShell();
        started = performance.now();
        start();
    }

    button.addEventListener('click', activate);
    hint.addEventListener('click', activate);
    openSite.addEventListener('change', () => syncMode(true));
    syncMode();
    openSite.parentElement.hidden = false;

    //the compact hint uses fewer words. Settle the active line when the layout changes
    matchMedia('(width < 440px)').addEventListener('change', () => switchHint(false));
    reduced.addEventListener('change', () => {
        switchHint(false);
        if (started !== null) finish();
        else reset();
    });
    window.addEventListener('resize', () => {
        if (started !== null && exitStart === null) sizeShell();
    });
    window.addEventListener('pagehide', () => {
        cancelAnimationFrame(frame);
        clearTimeout(recovery);
        frame = 0;
    });
    window.addEventListener('pageshow', event => {
        if (event.persisted) reset();
        syncMode();
    });
})();
