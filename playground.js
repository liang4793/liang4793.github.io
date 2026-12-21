(() => {
    'use strict';

    const root = document.documentElement;
    const welcome = document.querySelector('.welcome');
    const options = welcome.querySelector('.options');
    const banner = document.querySelector('.masthead');
    const title = banner.querySelector('h1');
    const balloons = Array.from(banner.querySelectorAll('.balloon'));
    const grid = document.querySelector('.cards');
    const cards = Array.from(grid.children);
    const rail = document.querySelector('.scrollbar');
    const thumb = rail.querySelector('.thumb');
    const reduced = matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
    const timelines = CSS.supports('animation-timeline: scroll(root)') &&
        CSS.supports('animation-range: 0px 100px');
    const setBalloonsActive = createBalloons(balloons, reduced);
    const clamp = value => Math.max(0, Math.min(1, value));
    const ease = (a, b, y) => {
        const t = clamp((y - a) / (b - a));
        return t * t * (3 - 2 * t);
    };

    let runway, bannerHeight, limit, travel, reveals, compact, linked, enterAt;
    let lastProgress;
    let lastPercent;
    let drag = null;

    function measure() {
        linked = timelines && !reduced.matches;
        root.classList.toggle('scroll-linked', linked);
        const top = grid.offsetTop;
        bannerHeight = banner.offsetHeight;
        runway = Math.max(1, top - bannerHeight);
        const height = root.clientHeight;
        const pageHeight = root.scrollHeight;
        limit = Math.max(0, pageHeight - height);
        rail.hidden = !limit;
        const track = rail.clientHeight;
        const length = Math.min(track, Math.max(44, track * Math.min(.18, height / pageHeight)));
        travel = track - length;

        //in short windows the heading and receding button share the same space
        compact = bannerHeight > runway * .49 || reduced.matches;
        enterAt = compact ? .19 : .27;
        reveals = cards.map(card => {
            const start = Math.max(.38 * runway, top + card.offsetTop - height * .96);
            const end = Math.min(limit, start + Math.min(290, height * .34));
            return { card, start: Math.min(end - 1, start), end };
        });
        thumb.style.height = length + 'px';
        if (linked) {
            for (const { card, start, end } of reveals) {
                card.style.setProperty('--reveal-start', start + 'px');
                card.style.setProperty('--reveal-end', end + 'px');
            }
        }
        lastProgress = undefined;
        paint();
    }

    function paintIntro(p, still) {
        const depth = ease(0, .58, p);
        const fade = compact ? ease(.1, .44, p) : ease(.16, .54, p);
        const hintFade = ease(.015, .22, p);
        welcome.style.transform = still || !depth ? 'none' :
            `perspective(1000px) translateZ(${-2400 * depth}px) rotateX(${depth * 14}deg)`;
        welcome.style.opacity = 1 - fade;
        welcome.style.setProperty('--hint-opacity', 1 - hintFade);
        welcome.inert = fade === 1;
        options.inert = hintFade > .8;

        const heading = compact ? ease(.44, .74, p) : ease(.24, .63, p);
        title.style.opacity = heading;
        title.style.transform = still ? 'none' :
            `translateY(${(1 - heading) * Math.min(38, runway * .05)}px) scale(${.92 + .08 * heading})`;
        balloons.forEach((balloon, i) => {
            const amount = ease(enterAt, enterAt + .49, p - .045 * i);
            const direction = i ? 1 : -1;
            const rest = 1 - amount;
            balloon.style.opacity = amount;
            balloon.style.transform = still ? 'none' :
                `translate(${direction * rest * 45}%, ${rest * 24}%) rotate(${direction * rest * 17}deg) scale(${1 - .23 * rest})`;
        });
    }

    function paint() {
        //native scrolling owns the page position. Never counter-scroll a moving layer
        const position = Math.max(0, Math.min(window.scrollY, limit));
        const p = clamp(position / runway);
        const still = reduced.matches;
        if (p !== lastProgress) {
            paintIntro(p, still);
            lastProgress = p;
        }
        setBalloonsActive(p > enterAt && position < runway + bannerHeight);

        //older browsers keep native sticky positioning and a simple reveal
        if (!linked) {
            for (const { card, start, end } of reveals) {
                const amount = ease(start, end, position);
                card.style.opacity = amount;
                card.style.transform = still ? 'none' : `translateY(${(1 - amount) * 32}px)`;
            }
        }
        const fraction = limit ? clamp(position / limit) : 0;
        thumb.style.transform = `translateY(${travel * fraction}px)`;
        const percent = Math.round(fraction * 100);
        if (percent !== lastPercent) {
            rail.setAttribute('aria-valuenow', percent);
            lastPercent = percent;
        }
    }

    function seek(y, smooth = true) {
        window.scrollTo({ top: y, behavior: smooth && !reduced.matches ? 'smooth' : 'instant' });
    }

    rail.addEventListener('pointerdown', event => {
        if (event.button !== 0 || !travel) return;
        event.preventDefault();
        const box = thumb.getBoundingClientRect();
        if (event.target !== thumb) {
            const y = event.clientY - rail.getBoundingClientRect().top - box.height / 2;
            seek(clamp(y / travel) * limit);
            return;
        }
        drag = { id: event.pointerId, y: event.clientY, start: window.scrollY };
        rail.setPointerCapture(event.pointerId);
        rail.classList.add('dragging');
    });
    rail.addEventListener('pointermove', event => {
        if (drag?.id !== event.pointerId) return;
        seek(drag.start + (event.clientY - drag.y) / travel * limit, false);
    });
    rail.addEventListener('lostpointercapture', () => {
        drag = null;
        rail.classList.remove('dragging');
    });
    rail.addEventListener('keydown', event => {
        const page = root.clientHeight * .88;
        const step = { ArrowUp: -60, ArrowDown: 60, PageUp: -page, PageDown: page, Home: -limit, End: limit };
        if (!Object.hasOwn(step, event.key)) return;
        event.preventDefault();
        seek(window.scrollY + step[event.key]);
    });

    root.classList.add('enhanced');
    window.addEventListener('scroll', paint, { passive: true });
    window.addEventListener('resize', measure);
    window.addEventListener('pageshow', event => {
        if (event.persisted) measure();
    });
    reduced.addEventListener('change', measure);
    measure();
})();
