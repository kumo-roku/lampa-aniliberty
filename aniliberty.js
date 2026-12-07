/*!
 * AniLiberty для Lampa v3
 * Офіційне AniLiberty API v1, без BWA/Lampac/проксі.
 * Власний екран у стилі BWA: фільтри (сезон/реліз, якість, порядок),
 * картки серій з превʼю, тривалістю і прогресом перегляду.
 * ES5 — для старих WebView на Android TV.
 */
(function () {
    'use strict';

    if (window.aniliberty_plugin_ready) return;
    window.aniliberty_plugin_ready = true;

    var VERSION = '3.1.0';
    var NAME = 'AniLiberty';
    var MIRRORS = ['https://anilibria.top', 'https://aniliberty.top'];

    var ICON = '<svg viewBox="0 0 24 24" fill="currentColor" xmlns="http://www.w3.org/2000/svg">' +
        '<path d="M12 2 3 7v10l9 5 9-5V7l-9-5zm0 2.3L18.7 8 12 11.7 5.3 8 12 4.3zM5 9.7l6 3.3v6.6l-6-3.3V9.7zm8 9.9V13l6-3.3v6.6l-6 3.3z"/></svg>';

    /* ================================================================== */
    /* Утиліти                                                             */
    /* ================================================================== */

    function sget(k, d) { try { return Lampa.Storage.get(k, d); } catch (e) { return d; } }
    function sset(k, v) { try { Lampa.Storage.set(k, v); } catch (e) { } }
    function noty(t) { try { Lampa.Noty.show(t); } catch (e) { console.log(NAME, t); } }

    function esc(s) {
        return String(s === undefined || s === null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function mirrorList() {
        var custom = (sget('aniliberty_mirror', '') || '').replace(/\/+$/, '');
        var saved = sget('aniliberty_last_mirror', '');
        var list = [];
        if (custom) list.push(custom);
        if (saved && list.indexOf(saved) < 0) list.push(saved);
        for (var i = 0; i < MIRRORS.length; i++) if (list.indexOf(MIRRORS[i]) < 0) list.push(MIRRORS[i]);
        return list;
    }

    function absUrl(u, host) {
        if (!u) return '';
        if (/^https?:\/\//i.test(u)) return u;
        if (u.indexOf('//') === 0) return 'https:' + u;
        return (host || MIRRORS[0]) + (u.charAt(0) === '/' ? '' : '/') + u;
    }

    function imgOf(obj, host) {
        if (!obj) return '';
        if (typeof obj === 'string') return absUrl(obj, host);
        var src = (obj.optimized && (obj.optimized.preview || obj.optimized.src)) || obj.preview || obj.src || obj.thumbnail || '';
        return absUrl(src, host);
    }

    function fmtDuration(sec) {
        sec = parseInt(sec, 10);
        if (!sec) return '';
        var m = Math.round(sec / 60);
        if (m < 60) return m + ' хв';
        return Math.floor(m / 60) + ' год ' + (m % 60) + ' хв';
    }

    function fmtDate(s) {
        if (!s) return '';
        var d = new Date(s);
        if (isNaN(d.getTime())) return '';
        var p = function (n) { return n < 10 ? '0' + n : n; };
        return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear();
    }

    function relTitle(r) { return (r && r.name && (r.name.main || r.name.english)) || ''; }

    function relSub(r) {
        var a = [];
        if (r.year) a.push(r.year);
        if (r.type && r.type.description) a.push(r.type.description);
        if (r.episodes_total) a.push(r.episodes_total + ' сер.');
        if (r.is_ongoing) a.push('онгоінг');
        return a.join(' · ');
    }

    var QUALITIES = ['1080', '720', '480'];

    function epUrl(ep, q, host) {
        var order = q === '480' ? ['480', '720', '1080'] : q === '720' ? ['720', '1080', '480'] : ['1080', '720', '480'];
        for (var i = 0; i < order.length; i++) if (ep['hls_' + order[i]]) return absUrl(ep['hls_' + order[i]], host);
        return '';
    }

    function epBestQuality(ep) {
        for (var i = 0; i < QUALITIES.length; i++) if (ep['hls_' + QUALITIES[i]]) return QUALITIES[i] + 'p';
        return '';
    }

    function epQualityMap(ep, host) {
        var m = {};
        for (var i = 0; i < QUALITIES.length; i++) {
            var q = QUALITIES[i];
            if (ep['hls_' + q]) m[q + 'p'] = absUrl(ep['hls_' + q], host);
        }
        return m;
    }

    function epHash(release, ep) {
        return Lampa.Utils.hash('aniliberty_' + release.id + '_' + (ep.id || ep.ordinal));
    }

    function epView(release, ep) {
        try { return Lampa.Timeline.view(epHash(release, ep)); } catch (e) { return { percent: 0, time: 0, duration: 0 }; }
    }

    /* ================================================================== */
    /* Мережа                                                              */
    /* ================================================================== */

    function Net() {
        var req = new Lampa.Reguest();

        function raw(url, ok, fail) {
            var nat = false;
            try { nat = Lampa.Platform.is('android') && typeof req.native === 'function'; } catch (e) { }
            var done = function (d) {
                if (typeof d === 'string') { try { d = JSON.parse(d); } catch (e) { return fail(); } }
                ok(d);
            };
            var xhr = function () { req.silent(url, done, fail, false, { dataType: 'json', timeout: 15000 }); };
            if (nat) req.native(url, done, xhr, false, { dataType: 'json', timeout: 15000 });
            else xhr();
        }

        this.get = function (path, ok, fail) {
            var list = mirrorList(), i = 0;
            (function next() {
                if (i >= list.length) return fail && fail();
                var host = list[i++];
                raw(host + path, function (d) { sset('aniliberty_last_mirror', host); ok(d, host); }, next);
            })();
        };

        this.raw = raw;
        this.clear = function () { try { req.clear(); } catch (e) { } };
    }

    /* ---------- назви з TMDB (бо Lampa може бути українською) ---------- */

    // Повертає масив назв: en, ru, ромадзі/альтернативні, оригінал
    function tmdbTitles(net, movie, cb) {
        var fallback = [movie.original_name, movie.original_title, movie.name, movie.title];
        var id = parseInt(movie.id, 10);
        if (!id || !Lampa.TMDB || typeof Lampa.TMDB.api !== 'function') return cb(fallback);

        var type = (movie.name || movie.first_air_date || movie.number_of_seasons) ? 'tv' : 'movie';
        var key = '';
        try { key = Lampa.TMDB.key(); } catch (e) { }
        var url = Lampa.TMDB.api(type + '/' + id + '?api_key=' + key +
            '&append_to_response=translations,alternative_titles&language=en');

        var finished = false;
        var timer = setTimeout(function () { if (!finished) { finished = true; cb(fallback); } }, 8000);

        net.raw(url, function (d) {
            if (finished) return;
            finished = true; clearTimeout(timer);

            var byLang = {};
            var tr = (d.translations && d.translations.translations) || [];
            for (var i = 0; i < tr.length; i++) {
                var t = tr[i], data = t.data || {};
                var n = data.name || data.title;
                if (n && !byLang[t.iso_639_1]) byLang[t.iso_639_1] = n;
            }

            var alts = [];
            var at = (d.alternative_titles && (d.alternative_titles.results || d.alternative_titles.titles)) || [];
            for (var j = 0; j < at.length; j++) {
                var a = at[j];
                // ромадзі та англійські варіанти — найкраще збігаються з AniLiberty
                if (/^(JP|US|GB)$/.test(a.iso_3166_1 || '') && /^[\x20-\x7E]+$/.test(a.title || '')) alts.push(a.title);
            }

            cb([
                d.name || d.title,            // англійська (language=en)
                byLang.en,
                byLang.ru,
                alts[0], alts[1], alts[2],
                d.original_name || d.original_title,
                movie.original_name, movie.original_title
            ]);
        }, function () {
            if (finished) return;
            finished = true; clearTimeout(timer);
            cb(fallback);
        });
    }

    function listOf(d) { return Array.isArray(d) ? d : (d && d.data) || []; }

    /* ---------- памʼять: який реліз відповідає картці Lampa ---------- */

    function mapKey(movie) {
        if (!movie || !movie.id || /^aniliberty_/.test(String(movie.id))) return '';
        return ((movie.name || movie.first_air_date || movie.number_of_seasons) ? 'tv' : 'movie') + '_' + movie.id;
    }
    function getMap() { var m = sget('aniliberty_map', {}); return (m && typeof m === 'object') ? m : {}; }
    function setMap(key, alias) { if (!key || !alias) return; var m = getMap(); m[key] = alias; sset('aniliberty_map', m); }
    function delMap(key) { var m = getMap(); if (m[key]) { delete m[key]; sset('aniliberty_map', m); } }

    /* ---------- «Мої тайтли»: що дивлюсь і скільки серій уже бачив ---------- */

    function getTracked() { var t = sget('aniliberty_tracked', {}); return (t && typeof t === 'object') ? t : {}; }
    function saveTracked(t) { sset('aniliberty_tracked', t); }
    function trackRelease(r, count, host) {
        if (!r || !r.id) return;
        var t = getTracked();
        t[r.id] = {
            id: r.id, alias: r.alias, title: relTitle(r), poster: imgOf(r.poster, host),
            year: r.year, seen: count, ts: Date.now()
        };
        // не більше 60 тайтлів
        var ids = Object.keys(t).sort(function (a, b) { return t[b].ts - t[a].ts; });
        for (var i = 60; i < ids.length; i++) delete t[ids[i]];
        saveTracked(t);
    }
    function updateSeen(r, count) {
        var t = getTracked();
        if (t[r.id]) { t[r.id].seen = Math.max(t[r.id].seen || 0, count); saveTracked(t); }
    }
    // Скільки серій зараз вийшло (за розкладом)
    function availableFromSchedule(item) {
        var p = item.published_release_episode;
        if (p && p.ordinal) return p.ordinal;
        if (item.next_release_episode_number) return item.next_release_episode_number - 1;
        return 0;
    }
    // Повертає {releaseId: кількість нових серій}
    function computeNew(week) {
        var t = getTracked(), out = {};
        for (var i = 0; i < week.length; i++) {
            var it = week[i], r = it.release;
            if (!r || !t[r.id]) continue;
            var diff = availableFromSchedule(it) - (t[r.id].seen || 0);
            if (diff > 0) out[r.id] = diff;
        }
        return out;
    }

    /* ---------- пропуск опенінгу/ендінгу (вбудовані сегменти Lampa) ---------- */

    function epSegments(ep) {
        if (sget('aniliberty_skip', 'on') === 'off') return null;
        var skip = [];
        var add = function (seg) {
            if (seg && seg.start !== null && seg.start !== undefined && seg.stop > seg.start) skip.push({ start: seg.start, end: seg.stop });
        };
        add(ep.opening); add(ep.ending);
        if (!skip.length) return null;
        var seg = { skip: skip };
        if (ep.duration) seg.duration_ms = ep.duration * 1000;
        return seg;
    }

    function hasSkip(ep) {
        return !!((ep.opening && ep.opening.start !== null && ep.opening.stop) || (ep.ending && ep.ending.start !== null && ep.ending.stop));
    }

    /* ================================================================== */
    /* Стилі                                                               */
    /* ================================================================== */

    function addStyles() {
        if (document.getElementById('aniliberty-css')) return;
        var css = '' +
            '.alib-item{position:relative;display:flex;align-items:stretch;border-radius:.6em;background:rgba(0,0,0,.3);margin-bottom:1em;overflow:hidden;}' +
            '.alib-item.focus{box-shadow:0 0 0 .2em #fff;background:rgba(255,255,255,.1);}' +
            '.alib-item__img{position:relative;flex-shrink:0;width:13em;min-height:7.3em;background:#1d1f20;}' +
            '.alib-item__img img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity .3s;}' +
            '.alib-item__img img.loaded{opacity:1;}' +
            '.alib-item__num{position:absolute;left:.5em;bottom:.5em;background:rgba(0,0,0,.65);padding:.2em .55em;border-radius:.3em;font-size:1.1em;font-weight:600;}' +
            '.alib-item__watched{position:absolute;right:.5em;top:.5em;background:#2ecc71;color:#000;border-radius:50%;width:1.6em;height:1.6em;display:none;align-items:center;justify-content:center;font-weight:700;}' +
            '.alib-item.watched .alib-item__watched{display:flex;}' +
            '.alib-item.watched .alib-item__img img{filter:brightness(.55);}' +
            '.alib-item__body{flex-grow:1;padding:1em 1.2em;display:flex;flex-direction:column;justify-content:space-between;min-width:0;}' +
            '.alib-item__head{display:flex;justify-content:space-between;align-items:flex-start;gap:1em;}' +
            '.alib-item__title{font-size:1.5em;font-weight:600;line-height:1.25;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;}' +
            '.alib-item__time{flex-shrink:0;opacity:.6;font-size:1.1em;padding-top:.2em;}' +
            '.alib-item__timeline{margin:.6em 0;}' +
            '.alib-item__foot{display:flex;justify-content:space-between;align-items:center;gap:1em;}' +
            '.alib-item__info{opacity:.55;font-size:1.05em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
            '.alib-item__quality{flex-shrink:0;border:1px solid rgba(255,255,255,.5);border-radius:.3em;padding:.15em .5em;font-size:.95em;font-weight:600;}' +
            '.alib-head{display:flex;align-items:center;gap:1em;margin-bottom:1.2em;padding:0 .2em;}' +
            '.alib-head__title{font-size:1.6em;font-weight:600;}' +
            '.alib-head__sub{opacity:.55;font-size:1.1em;}' +
            '.alib-head__badge{margin-left:auto;background:#e63946;border-radius:.3em;padding:.2em .6em;font-weight:600;}' +
            '.alib-empty{padding:3em 1em;text-align:center;opacity:.7;font-size:1.3em;line-height:1.5;}' +
            '.alib-empty .selector{display:inline-block;margin-top:1em;padding:.5em 1.2em;border-radius:.4em;background:rgba(255,255,255,.1);}' +
            '.alib-empty .selector.focus{background:#fff;color:#000;}' +
            '.view--aniliberty svg{width:1.6em;height:1.6em;}';
        var st = document.createElement('style');
        st.id = 'aniliberty-css';
        st.textContent = css;
        document.head.appendChild(st);
    }

    /* ================================================================== */
    /* Компонент (екран як у BWA)                                          */
    /* ================================================================== */

    function Component(object) {
        var self = this;
        var net = new Net();
        var scroll = new Lampa.Scroll({ mask: true, over: true });
        var files = new Lampa.Explorer(object);
        var filter = new Lampa.Filter(object);

        var host = MIRRORS[0];
        var releases = [];   // знайдені релізи (сезони)
        var release = null;  // поточний реліз з серіями
        var episodes = [];
        var last = null;
        var lastIndex = 0;

        var choice = {
            release: 0,
            quality: QUALITIES.indexOf(sget('aniliberty_quality', '1080') + '') > -1 ? QUALITIES.indexOf(sget('aniliberty_quality', '1080') + '') : 0,
            order: sget('aniliberty_order', 'asc') === 'desc' ? 1 : 0
        };

        this.create = function () {
            this.activity.loader(true);

            filter.onSearch = function (value) {
                Lampa.Activity.replace({ search: value, aniliberty_alias: '', clarification: true });
            };
            filter.onBack = function () { self.start(); };
            filter.onSelect = function (type, a, b) {
                if (type === 'sort') {
                    Lampa.Select.close();
                    if (a.index === choice.release) return self.start();
                    choice.release = a.index;
                    if (key && releases[a.index]) setMap(key, releases[a.index].alias || releases[a.index].id);
                    return self.loadRelease();
                }
                if (type === 'filter') {
                    if (a.reset) {
                        choice.release = 0;
                        choice.order = 0;
                    } else if (a.wrong) {
                        Lampa.Select.close();
                        delMap(key);
                        Lampa.Input.edit({ title: 'Пошук в AniLiberty', value: '', free: true, nosave: true }, function (v) {
                            if (v) filter.onSearch(v); else self.start();
                        });
                        return;
                    } else if (a.stype === 'release') {
                        choice.release = b.index;
                        if (key && releases[b.index]) setMap(key, releases[b.index].alias || releases[b.index].id);
                    } else if (a.stype === 'quality') {
                        choice.quality = b.index;
                        sset('aniliberty_quality', QUALITIES[b.index]);
                    } else if (a.stype === 'order') {
                        choice.order = b.index;
                        sset('aniliberty_order', b.index ? 'desc' : 'asc');
                    }
                    Lampa.Select.close();
                    if (a.stype === 'release' || a.reset) self.loadRelease();
                    else { self.updateFilter(); self.draw(); }
                }
            };

            // кнопку «Сортування» перетворюємо на «Сезон»
            try { filter.render().find('.filter--sort span').text('Сезон'); } catch (e) { }

            scroll.body().addClass('torrent-list');
            files.appendFiles(scroll.render());
            files.appendHead(filter.render());
            try { scroll.minus(files.render().find('.explorer__files-head')); } catch (e) { }

            try {
                Lampa.Player.listener.follow('destroy', function () {
                    if (release) self.draw(true);
                });
            } catch (e) { }

            this.search();
            return this.render();
        };

        /* ---------- пошук ---------- */

        var key = mapKey(object.movie);

        this.search = function () {
            if (object.aniliberty_alias) {
                releases = [];
                return this.loadRelease(object.aniliberty_alias, true);
            }

            var m = object.movie || {};
            // уже знаємо, який це реліз — відкриваємо одразу
            var known = key && !object.search ? getMap()[key] : '';
            if (known) { releases = []; return this.loadRelease(known, true); }

            if (object.search) return runQueries([object.search], m);
            tmdbTitles(net, m, function (titles) { runQueries(titles, m); });
        };

        // Шукає за кожною назвою, збирає всі результати й ранжує за схожістю назв
        function runQueries(queries, m) {
            var seen = {}, list = [];
            for (var i = 0; i < queries.length; i++) {
                var q = (queries[i] || '').replace(/\s+/g, ' ').trim();
                if (q && !seen[q.toLowerCase()]) { seen[q.toLowerCase()] = 1; list.push(q); }
            }

            // Назви для порівняння: усе з TMDB + те, що бачить користувач (укр)
            var refs = list.concat([m.name, m.title, m.original_name, m.original_title]);
            var year = parseInt(((m.first_air_date || m.release_date || '') + '').slice(0, 4), 10) || 0;

            var found = {}, order = [], idx = 0, failed = false, okCount = 0;
            var maxQueries = Math.min(list.length, 6);

            (function next() {
                if (idx >= maxQueries) return finish();
                net.get('/api/v1/app/search/releases?query=' + encodeURIComponent(list[idx++]), function (d, h) {
                    host = h; okCount++;
                    var res = listOf(d);
                    for (var k = 0; k < res.length; k++) {
                        var r = res[k];
                        if (r && r.id !== undefined && !found[r.id]) { found[r.id] = r; order.push(r); }
                    }
                    // точний збіг уже є — далі можна не шукати
                    if (bestScore(order, refs, year) >= 100) return finish();
                    next();
                }, function () { failed = true; next(); });
            })();

            function finish() {
                if (!order.length) {
                    if (failed && !okCount) return self.empty('Сервер AniLiberty не відповідає.<br>Спробуйте пізніше або вкажіть інше дзеркало в налаштуваннях.');
                    return self.empty('Цього тайтлу немає в AniLiberty — його не озвучували.<br>Можна пошукати в YummyAnime.', { yummy: true });
                }
                var ranked = order.map(function (r) { return { r: r, s: scoreRelease(r, refs, year) }; });
                ranked.sort(function (a, b) { return b.s - a.s || (a.r.year || 0) - (b.r.year || 0); });

                // показуємо лише справжні збіги; чужі тайтли не підсовуємо
                var good = ranked.filter(function (x) { return x.s >= 45; });
                if (!good.length) {
                    return self.empty('Цього тайтлу немає в AniLiberty — його не озвучували.<br>' +
                        'Можна пошукати в YummyAnime.', { yummy: true });
                }

                releases = good.map(function (x) { return x.r; });
                choice.release = 0;
                // ручний пошук або дуже точний збіг — запамʼятовуємо
                if (key && (object.search || good[0].s >= 90)) setMap(key, releases[0].alias || releases[0].id);
                self.loadRelease(null, true);
            }
        }

        /* ---------- схожість назв ---------- */

        function norm(s) {
            return (s || '').toString().toLowerCase()
                .replace(/ё/g, 'е').replace(/[ії]/g, 'и').replace(/є/g, 'е').replace(/ґ/g, 'г')
                .replace(/[^a-zа-я0-9\u3040-\u30ff\u4e00-\u9fff]+/g, ' ')
                .replace(/\s+/g, ' ').trim();
        }

        function words(s) {
            return norm(s).split(' ').filter(function (w) { return w.length > 1 && !/^(the|of|no|wa|ga|to|na|a|and|и|в|на)$/.test(w); });
        }

        function similarity(a, b) {
            var na = norm(a), nb = norm(b);
            if (!na || !nb) return 0;
            if (na === nb) return 100;
            var ca = na.replace(/ /g, ''), cb = nb.replace(/ /g, '');
            if (ca === cb) return 98;
            // один містить інший (сезони: «Назва 2», «Назва: Продовження»)
            if (ca.length > 3 && cb.length > 3 && (ca.indexOf(cb) === 0 || cb.indexOf(ca) === 0)) return 85;
            if (ca.length > 5 && cb.length > 5 && (ca.indexOf(cb) > -1 || cb.indexOf(ca) > -1)) return 75;
            var wa = words(a), wb = words(b);
            if (!wa.length || !wb.length) return 0;
            var common = 0;
            for (var i = 0; i < wa.length; i++) {
                for (var j = 0; j < wb.length; j++) {
                    // збіг слова або спільна основа (монолог/монологи, травниці/травника)
                    if (wa[i] === wb[j] || (wa[i].length > 4 && wb[j].length > 4 && wa[i].slice(0, 5) === wb[j].slice(0, 5))) { common++; break; }
                }
            }
            return Math.round(70 * common / Math.max(wa.length, wb.length));
        }

        function releaseNames(r) {
            var n = r.name || {};
            var list = [n.main, n.english];
            var alt = n.alternative;
            if (alt) list = list.concat(Array.isArray(alt) ? alt : String(alt).split(/[;,\n]|\s\/\s/));
            return list.filter(Boolean);
        }

        function scoreRelease(r, refs, year) {
            var names = releaseNames(r), best = 0;
            for (var i = 0; i < names.length; i++) {
                for (var j = 0; j < refs.length; j++) {
                    if (!refs[j]) continue;
                    var s = similarity(names[i], refs[j]);
                    if (s > best) best = s;
                }
            }
            if (year && r.year) {
                var dy = Math.abs(r.year - year);
                if (dy === 0) best += 10; else if (dy === 1) best += 4; else if (dy > 3) best -= 5;
            }
            return best;
        }

        function bestScore(list, refs, year) {
            var b = 0;
            for (var i = 0; i < list.length; i++) b = Math.max(b, scoreRelease(list[i], refs, year));
            return b;
        }

        // expand = підтягнути всю франшизу (усі сезони й фільми) у вкладку
        this.loadRelease = function (alias, expand) {
            var target = alias || (releases[choice.release] && (releases[choice.release].alias || releases[choice.release].id));
            if (!target) return this.empty('Немає релізу для показу.');

            this.activity.loader(true);
            net.get('/api/v1/anime/releases/' + encodeURIComponent(target), function (r, h) {
                host = h;
                release = r;
                if (!releases.length) releases = [r];
                episodes = (r.episodes || []).filter(function (e) { return e.hls_1080 || e.hls_720 || e.hls_480; });
                episodes.sort(function (a, b) {
                    var x = a.sort_order !== undefined && a.sort_order !== null ? a.sort_order : a.ordinal;
                    var y = b.sort_order !== undefined && b.sort_order !== null ? b.sort_order : b.ordinal;
                    return (x || 0) - (y || 0);
                });
                lastIndex = 0;
                updateSeen(r, episodes.length);

                var finish = function () { self.updateFilter(); self.draw(); };
                if (!expand) return finish();

                net.get('/api/v1/anime/franchises/release/' + r.id, function (fr) {
                    var f = Array.isArray(fr) ? fr[0] : fr;
                    var list = (f && f.franchise_releases) || [];
                    list = list.slice().sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); })
                        .map(function (x) { return x.release; }).filter(Boolean);
                    if (list.length > 1) {
                        releases = list;
                        choice.release = 0;
                        for (var i = 0; i < list.length; i++) if (list[i].id === r.id) choice.release = i;
                    }
                    finish();
                }, finish);
            }, function () {
                self.empty('Не вдалося завантажити реліз. Перевірте зʼєднання.');
            });
        };

        // Коротка назва для кнопки: «ТВ 2023», «Фільм 2024»…
        function seasonLabel(r, i) {
            if (!r) return '';
            var t = (r.type && r.type.description) || '';
            return (i + 1) + '. ' + [t, r.year].filter(Boolean).join(' ');
        }

        /* ---------- фільтри-вкладки ---------- */

        this.updateFilter = function () {
            var items = [];

            // сезони — окрема кнопка «Сезон» поруч із «Фільтр»
            var sortBtn = filter.render().find('.filter--sort');
            if (releases.length > 1) {
                filter.set('sort', releases.map(function (r, i) {
                    return { title: relTitle(r), subtitle: relSub(r), selected: i === choice.release, index: i };
                }));
                filter.chosen('sort', [seasonLabel(releases[choice.release], choice.release)]);
                sortBtn.removeClass('hide').show();
            } else {
                sortBtn.addClass('hide').hide();
            }

            items.push({
                title: 'Якість',
                subtitle: QUALITIES[choice.quality] + 'p',
                stype: 'quality',
                items: QUALITIES.map(function (q, i) { return { title: q + 'p', selected: i === choice.quality, index: i }; })
            });

            items.push({
                title: 'Порядок серій',
                subtitle: choice.order ? 'Спочатку нові' : 'Від першої',
                stype: 'order',
                items: [
                    { title: 'Від першої', selected: choice.order === 0, index: 0 },
                    { title: 'Спочатку нові', selected: choice.order === 1, index: 1 }
                ]
            });

            if (key) items.push({ title: 'Це не той тайтл', subtitle: 'Знайти правильний вручну', wrong: true });
            items.push({ title: 'Скинути', reset: true });

            filter.set('filter', items);

            var chosen = [QUALITIES[choice.quality] + 'p'];
            filter.chosen('filter', chosen);
        };

        /* ---------- малювання ---------- */

        this.draw = function (keepFocus) {
            scroll.clear();
            last = null;

            if (!release) return;

            if (!episodes.length) {
                var why = release.is_blocked_by_geo ? 'Реліз заблоковано у вашому регіоні.'
                    : release.is_blocked_by_copyrights ? 'Реліз знято через авторські права.'
                        : 'Серій з озвучкою ще немає.';
                return this.empty(why);
            }

            var head = $('<div class="alib-head">' +
                '<div><div class="alib-head__title">' + esc(relTitle(release)) + '</div>' +
                '<div class="alib-head__sub">' + esc([release.name && release.name.english, relSub(release)].filter(Boolean).join(' · ')) + '</div></div>' +
                '<div class="alib-head__badge">AniLiberty</div></div>');
            scroll.append(head);

            var order = episodes.map(function (e, i) { return i; });
            if (choice.order === 1) order.reverse();

            var q = QUALITIES[choice.quality];
            var focusEl = null;

            order.forEach(function (i) {
                var ep = episodes[i];
                var view = epView(release, ep);
                var watched = view && view.percent >= 90;

                var info = [];
                if (ep.name_english) info.push(ep.name_english);
                var date = fmtDate(ep.published_at || ep.updated_at);
                if (date) info.push(date);
                if (hasSkip(ep) && sget('aniliberty_skip', 'on') !== 'off') info.push('⏭ пропуск опенінгу');

                var item = $('<div class="alib-item selector' + (watched ? ' watched' : '') + '">' +
                    '<div class="alib-item__img"><img alt=""><div class="alib-item__num">' + esc(ep.ordinal) + '</div><div class="alib-item__watched">✓</div></div>' +
                    '<div class="alib-item__body">' +
                    '<div class="alib-item__head"><div class="alib-item__title">' + esc(ep.name ? ('Серія ' + ep.ordinal + ' — ' + ep.name) : ('Серія ' + ep.ordinal)) + '</div>' +
                    '<div class="alib-item__time">' + esc(fmtDuration(ep.duration)) + '</div></div>' +
                    '<div class="alib-item__timeline"></div>' +
                    '<div class="alib-item__foot"><div class="alib-item__info">' + esc(info.join(' · ')) + '</div>' +
                    '<div class="alib-item__quality">' + esc(ep['hls_' + q] ? q + 'p' : epBestQuality(ep)) + '</div></div>' +
                    '</div></div>');

                var img = item.find('img')[0];
                var src = imgOf(ep.preview, host) || imgOf(release.poster, host);
                if (src) {
                    img.onload = function () { img.className = 'loaded'; };
                    img.onerror = function () { img.style.display = 'none'; };
                    img.src = src;
                }

                try {
                    var tl = Lampa.Timeline.render(view);
                    if (tl) item.find('.alib-item__timeline').append(tl);
                } catch (e) { }

                item.on('hover:focus', function (e) {
                    last = e.target;
                    lastIndex = i;
                    scroll.update($(e.target), true);
                });
                item.on('hover:enter', function () { self.play(i); });
                item.on('hover:long', function () { self.contextMenu(i); });

                scroll.append(item);
                if (keepFocus && i === lastIndex) focusEl = item[0];
            });

            if (!keepFocus) {
                // фокус на першій непереглянутій серії
                var items = scroll.render().find('.alib-item');
                var firstNew = scroll.render().find('.alib-item:not(.watched)').first();
                focusEl = (firstNew.length ? firstNew : items.first())[0];
            }
            last = focusEl;

            this.activity.loader(false);
            this.activity.toggle();
        };

        this.empty = function (msg, opt) {
            opt = opt || {};
            scroll.clear();
            var box = $('<div class="alib-empty">' + msg + '<br>' +
                (opt.yummy && key ? '<div class="selector alib-yummy">🍣 Відкрити в YummyAnime</div> ' : '') +
                '<div class="selector alib-manual">🔎 Шукати вручну</div></div>');
            box.find('.alib-manual').on('hover:enter', function () {
                Lampa.Input.edit({ title: 'Пошук в AniLiberty', value: object.search || '', free: true, nosave: true }, function (v) {
                    if (v) filter.onSearch(v);
                    else self.start();
                });
            });
            box.find('.alib-yummy').on('hover:enter', openYummy);
            scroll.append(box);
            last = box.find('.selector')[0];
            this.activity.loader(false);
            this.activity.toggle();
        };

        /* ---------- дії ---------- */

        // Повертаємось на картку і натискаємо кнопку плагіна YummyAnime
        function openYummy() {
            var mine = self.activity;
            Lampa.Activity.backward();
            var tries = 0;
            (function check() {
                var act = Lampa.Activity.active();
                var ready = act && act.activity && act.activity !== mine && act.activity.render;
                if (ready) {
                    var root = act.activity.render();
                    // «Дивитись» від YummyAnime, інакше — сторінка тайтлу YummyAnime
                    var btn = root.find('.view--yummyanime-watch');
                    if (!btn.length) btn = root.find('.view--yummyanime');
                    if (btn.length) {
                        btn = btn.first();
                        setTimeout(function () {
                            try { Lampa.Controller.toggle('full_start'); } catch (e) { }
                            btn.trigger('hover:enter');
                        }, 250);
                        return;
                    }
                }
                if (++tries < 25) return setTimeout(check, 200);
                noty('Кнопку YummyAnime не знайдено на картці — перевірте, що плагін YummyAnime встановлено');
            })();
        }

        this.play = function (index) {
            var q = QUALITIES[choice.quality];
            var title = relTitle(release);
            var poster = imgOf(release.poster, host);
            var playlist = episodes.map(function (ep) {
                var hash = epHash(release, ep);
                var p = {
                    title: title + ' — Серія ' + ep.ordinal + (ep.name ? ' · ' + ep.name : ''),
                    url: epUrl(ep, q, host),
                    quality: epQualityMap(ep, host),
                    poster: poster
                };
                try { p.timeline = Lampa.Timeline.view(hash); p.timeline.hash = hash; } catch (e) { }
                var seg = epSegments(ep);
                if (seg) p.segments = seg;
                return p;
            });

            trackRelease(release, episodes.length, host);
            Lampa.Player.play(playlist[index]);
            Lampa.Player.playlist(playlist);
        };

        this.contextMenu = function (index) {
            var ep = episodes[index];
            var hash = epHash(release, ep);
            var ctrl = Lampa.Controller.enabled().name;
            Lampa.Select.show({
                title: 'Серія ' + ep.ordinal,
                items: [
                    { title: 'Позначити переглянутою', action: 'watched' },
                    { title: 'Зняти позначку', action: 'unwatched' },
                    { title: 'Позначити всі попередні', action: 'before' }
                ],
                onBack: function () { Lampa.Controller.toggle(ctrl); },
                onSelect: function (a) {
                    var mark = function (e, pct) {
                        var h = epHash(release, e);
                        var dur = parseInt(e.duration, 10) || 1440;
                        try { Lampa.Timeline.update({ hash: h, percent: pct, time: pct ? dur : 0, duration: dur }); } catch (err) { }
                    };
                    if (a.action === 'watched') mark(ep, 100);
                    if (a.action === 'unwatched') mark(ep, 0);
                    if (a.action === 'before') for (var i = 0; i <= index; i++) mark(episodes[i], 100);
                    self.draw(true);
                    Lampa.Controller.toggle(ctrl);
                }
            });
        };

        /* ---------- керування пультом ---------- */

        this.start = function () {
            if (Lampa.Activity.active().activity !== this.activity) return;

            try {
                Lampa.Background.immediately(object.movie && object.movie.background_image
                    ? object.movie.background_image
                    : Lampa.Utils.cardImgBackground(object.movie));
            } catch (e) { }

            Lampa.Controller.add('content', {
                toggle: function () {
                    Lampa.Controller.collectionSet(scroll.render(), files.render());
                    Lampa.Controller.collectionFocus(last || false, scroll.render());
                },
                up: function () {
                    if (Navigator.canmove('up')) Navigator.move('up');
                    else Lampa.Controller.toggle('head');
                },
                down: function () { Navigator.move('down'); },
                right: function () {
                    if (Navigator.canmove('right')) Navigator.move('right');
                    else filter.show('Фільтр', 'filter');
                },
                left: function () {
                    if (Navigator.canmove('left')) Navigator.move('left');
                    else Lampa.Controller.toggle('menu');
                },
                back: this.back
            });
            Lampa.Controller.toggle('content');
        };

        this.render = function () { return files.render(); };
        this.back = function () { Lampa.Activity.backward(); };
        this.pause = function () { };
        this.stop = function () { };
        this.destroy = function () {
            net.clear();
            try { files.destroy(); } catch (e) { }
            try { scroll.destroy(); } catch (e) { }
            releases = episodes = null;
            release = null;
        };
    }

    /* ================================================================== */
    /* Точки входу                                                         */
    /* ================================================================== */

    function openForMovie(movie) {
        Lampa.Activity.push({
            url: '',
            title: NAME,
            component: 'aniliberty',
            movie: movie,
            search: '',
            page: 1
        });
    }

    function openRelease(r, host) {
        var poster = imgOf(r.poster, host);
        Lampa.Activity.push({
            url: '',
            title: NAME,
            component: 'aniliberty',
            aniliberty_alias: r.alias || r.id,
            movie: {
                id: 'aniliberty_' + r.id,
                title: relTitle(r),
                name: relTitle(r),
                original_title: (r.name && r.name.english) || relTitle(r),
                overview: r.description || '',
                img: poster,
                poster: poster,
                background_image: poster,
                release_date: r.year ? r.year + '-01-01' : ''
            },
            page: 1
        });
    }

    function addCardButton() {
        Lampa.Listener.follow('full', function (e) {
            if (e.type !== 'complite') return;
            try {
                var movie = e.data && e.data.movie;
                if (!movie) return;
                var render = e.object.activity.render();
                if (render.find('.view--aniliberty').length) return;

                var btn = $('<div class="full-start__button selector view--aniliberty">' + ICON + '<span>' + NAME + '</span></div>');
                btn.on('hover:enter', function () { openForMovie(movie); });

                var anchor = render.find('.view--torrent');
                if (anchor.length) anchor.after(btn);
                else render.find('.full-start__buttons, .full-start-new__buttons').first().append(btn);
            } catch (err) { console.log(NAME, err); }
        });
    }

    // Ліве меню: пошук, мої тайтли, розклад, нові релізи
    var DAYS = ['', 'Понеділок', 'Вівторок', 'Середа', 'Четвер', "Пʼятниця", 'Субота', 'Неділя'];

    function menuController() {
        try { return Lampa.Controller.enabled().name; } catch (e) { return 'menu'; }
    }

    function scheduleItem(it) {
        var r = it.release || {};
        var n = availableFromSchedule(it);
        var sub = [];
        if (n) sub.push('вийшло серій: ' + n);
        if (it.next_release_episode_number && !it.full_season_is_released) sub.push('наступна: ' + it.next_release_episode_number);
        if (it.full_season_is_released) sub.push('сезон завершено');
        return { title: relTitle(r), subtitle: sub.join(' · '), release: r };
    }

    function showList(title, items, host, back) {
        Lampa.Select.show({
            title: title,
            items: items.length ? items : [{ title: 'Тут поки порожньо', empty: true }],
            onBack: back,
            onSelect: function (a) {
                if (a.release) openRelease(a.release, host);
                else if (a.action) a.action();
                else back();
            }
        });
    }

    function openMenu() {
        var ctrl = menuController();
        var net = new Net();
        var backToRoot = function () { openMenuRoot(net, ctrl); };
        openMenuRoot(net, ctrl, backToRoot);
    }

    function openMenuRoot(net, ctrl) {
        var back = function () { Lampa.Controller.toggle(ctrl); };
        var root = function () { openMenuRoot(net, ctrl); };
        var newCount = 0, nw = sget('aniliberty_new', {});
        for (var k in nw) if (nw.hasOwnProperty(k)) newCount++;
        var trackedCount = Object.keys(getTracked()).length;

        Lampa.Select.show({
            title: NAME,
            items: [
                { title: '🔎 Пошук', id: 'search' },
                { title: '⭐ Мої тайтли', subtitle: newCount ? ('🆕 нові серії в ' + newCount + ' тайтл.') : (trackedCount ? trackedCount + ' тайтл.' : 'зʼявляться після перегляду'), id: 'mine' },
                { title: '📅 Сьогодні виходить', id: 'today' },
                { title: '📆 Розклад на тиждень', id: 'week' },
                { title: '🆕 Останні оновлення', id: 'latest' }
            ],
            onBack: back,
            onSelect: function (a) {
                if (a.id === 'search') {
                    Lampa.Input.edit({ title: 'Пошук в AniLiberty', value: '', free: true, nosave: true }, function (v) {
                        if (!v) return root();
                        Lampa.Activity.push({ url: '', title: NAME, component: 'aniliberty', search: v, movie: { title: v, name: v }, page: 1 });
                    });
                } else if (a.id === 'mine') {
                    loadWeek(net, function (week, host) {
                        var fresh = computeNew(week || []);
                        sset('aniliberty_new', fresh);
                        updateMenuBadge(fresh);
                        var t = getTracked();
                        var ids = Object.keys(t).sort(function (x, y) {
                            var nx = fresh[x] ? 1 : 0, ny = fresh[y] ? 1 : 0;
                            return (ny - nx) || (t[y].ts - t[x].ts);
                        });
                        var items = ids.map(function (id) {
                            var it = t[id];
                            return {
                                title: (fresh[id] ? '🆕 ' : '') + it.title,
                                subtitle: fresh[id] ? ('+' + fresh[id] + ' нов. сер.') : ('переглянуто серій: ' + (it.seen || 0)),
                                release: { id: it.id, alias: it.alias, name: { main: it.title }, year: it.year, poster: it.poster }
                            };
                        });
                        if (items.length) items.push({ title: '🗑 Очистити список', action: function () {
                            saveTracked({}); sset('aniliberty_new', {}); updateMenuBadge({}); noty('Список очищено'); root();
                        } });
                        showList('Мої тайтли', items, host, root);
                    }, root);
                } else if (a.id === 'today') {
                    Lampa.Loading.start(function () { net.clear(); Lampa.Loading.stop(); });
                    net.get('/api/v1/anime/schedule/now', function (d, host) {
                        Lampa.Loading.stop();
                        var list = (d && d.today) || [];
                        showList('Сьогодні виходить', list.map(scheduleItem), host, root);
                    }, function () { Lampa.Loading.stop(); noty('AniLiberty: сервер не відповідає.'); root(); });
                } else if (a.id === 'week') {
                    loadWeek(net, function (week, host) {
                        var byDay = {};
                        week.forEach(function (it) {
                            var d = (it.release && it.release.publish_day && it.release.publish_day.value) || 0;
                            (byDay[d] = byDay[d] || []).push(it);
                        });
                        var today = ((new Date()).getDay() + 6) % 7 + 1; // 1 = понеділок
                        var days = [];
                        for (var i = 0; i < 7; i++) {
                            var d = ((today - 1 + i) % 7) + 1;
                            if (!byDay[d]) continue;
                            days.push({ title: DAYS[d] + (i === 0 ? ' (сьогодні)' : ''), subtitle: byDay[d].length + ' тайтл.', day: d });
                        }
                        var showDays = function () {
                            Lampa.Select.show({
                                title: 'Розклад на тиждень',
                                items: days,
                                onBack: root,
                                onSelect: function (x) { showList(DAYS[x.day], byDay[x.day].map(scheduleItem), host, showDays); }
                            });
                        };
                        showDays();
                    }, root);
                } else if (a.id === 'latest') {
                    Lampa.Loading.start(function () { net.clear(); Lampa.Loading.stop(); });
                    net.get('/api/v1/anime/releases/latest?limit=40', function (d, host) {
                        Lampa.Loading.stop();
                        showList('Останні оновлення', listOf(d).map(function (r) {
                            return { title: relTitle(r), subtitle: relSub(r), release: r };
                        }), host, root);
                    }, function () { Lampa.Loading.stop(); noty('AniLiberty: сервер не відповідає.'); root(); });
                }
            }
        });
    }

    function loadWeek(net, ok, fail) {
        Lampa.Loading.start(function () { net.clear(); Lampa.Loading.stop(); });
        net.get('/api/v1/anime/schedule/week', function (d, host) {
            Lampa.Loading.stop();
            ok(Array.isArray(d) ? d : listOf(d), host);
        }, function () {
            Lampa.Loading.stop();
            noty('AniLiberty: сервер не відповідає.');
            if (fail) fail();
        });
    }

    var menuItem = null;

    function updateMenuBadge(fresh) {
        if (!menuItem) return;
        var n = 0;
        for (var k in fresh) if (fresh.hasOwnProperty(k)) n++;
        menuItem.find('.menu__text').text(n ? NAME + ' • ' + n : NAME);
    }

    // Раз на запуск тихо перевіряємо, чи вийшли нові серії «моїх» тайтлів
    function checkNewEpisodes() {
        if (!Object.keys(getTracked()).length) return;
        var net = new Net();
        net.get('/api/v1/anime/schedule/week', function (d) {
            var fresh = computeNew(Array.isArray(d) ? d : listOf(d));
            sset('aniliberty_new', fresh);
            updateMenuBadge(fresh);
            var n = Object.keys(fresh).length;
            var today = new Date().toDateString();
            if (n && sget('aniliberty_new_noty', '') !== today && sget('aniliberty_notify', 'on') !== 'off') {
                sset('aniliberty_new_noty', today);
                noty('AniLiberty: нові серії в ' + n + ' тайтл. — дивіться «Мої тайтли»');
            }
        }, function () { });
    }

    function addMenuItem() {
        menuItem = $('<li class="menu__item selector" data-action="aniliberty">' +
            '<div class="menu__ico">' + ICON + '</div><div class="menu__text">' + NAME + '</div></li>');
        menuItem.on('hover:enter', openMenu);
        $('.menu .menu__list').eq(0).append(menuItem);
        updateMenuBadge(sget('aniliberty_new', {}) || {});
    }

    function addSettings() {
        if (!Lampa.SettingsApi) return;
        Lampa.SettingsApi.addComponent({ component: 'aniliberty', name: NAME, icon: ICON });
        Lampa.SettingsApi.addParam({
            component: 'aniliberty',
            param: { name: 'aniliberty_quality', type: 'select', values: { '1080': '1080p', '720': '720p', '480': '480p' }, 'default': '1080' },
            field: { name: 'Якість за замовчуванням', description: 'Можна змінити у фільтрі та в плеєрі' }
        });
        Lampa.SettingsApi.addParam({
            component: 'aniliberty',
            param: { name: 'aniliberty_skip', type: 'select', values: { on: 'Увімкнено', off: 'Вимкнено' }, 'default': 'on' },
            field: { name: 'Пропуск опенінгу та ендінгу', description: 'Автоматично чи кнопкою — налаштовується в плеєрі Lampa (Сегменти)' }
        });
        Lampa.SettingsApi.addParam({
            component: 'aniliberty',
            param: { name: 'aniliberty_notify', type: 'select', values: { on: 'Так', off: 'Ні' }, 'default': 'on' },
            field: { name: 'Сповіщати про нові серії', description: 'Раз на день, для тайтлів із «Моїх тайтлів»' }
        });
        Lampa.SettingsApi.addParam({
            component: 'aniliberty',
            param: { name: 'aniliberty_mirror', type: 'input', values: '', 'default': '' },
            field: { name: 'Власне дзеркало API', description: 'Напр. https://aniliberty.top — порожньо = автоматично' }
        });
    }

    function start() {
        addStyles();
        Lampa.Component.add('aniliberty', Component);
        try { addSettings(); } catch (e) { console.log(NAME, e); }
        addCardButton();
        addMenuItem();
        setTimeout(checkNewEpisodes, 5000);
        window.aniliberty_debug = { checkNew: checkNewEpisodes, openMenu: openMenu, version: VERSION };
        try {
            if (Array.isArray(Lampa.Manifest.plugins)) {
                Lampa.Manifest.plugins.push({ type: 'video', version: VERSION, name: NAME, description: 'AniLiberty напряму, до 1080p' });
            }
        } catch (e) { }
        console.log(NAME, 'plugin v' + VERSION + ' loaded');
    }

    if (window.appready) start();
    else Lampa.Listener.follow('app', function (e) { if (e.type === 'ready') start(); });
})();
