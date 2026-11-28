(function () {
  'use strict';

  /* ---------------------------------------------------------------- *
   *  Constants
   * ---------------------------------------------------------------- */

  var DAY = 86400000;
  var INTERVALS = [0, 1, 2, 4, 7, 14];
  var STORE_KEY = 'jp8-japanese-study-v1';
  var ROUTES = ['home', 'vocab', 'kanji', 'grammar', 'study', 'saved', 'progress'];
  var DECK_NAMES = { vocab: 'Vocabulary', kanji: 'Kanji', structures: 'Grammar', sentences: 'Sentences', mixed: 'Mixed review' };

  var ICON = {
    speak: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6.2 9H3v6h3.2L11 19V5Z" fill="currentColor"/><path d="M15 8.7a4.6 4.6 0 0 1 0 6.6M17.7 5.9a8.4 8.4 0 0 1 0 12.2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>'
  };

  var state = {
    loaded: false,
    error: null,
    items: { vocab: [], kanji: [], structures: [] },
    byType: {},
    structuresById: {},
    readings: new Map(),
    progress: {},
    activity: {},
    settings: { theme: null, saved: [], goal: 10 },
    route: '',
    session: null,
    browse: {},
    setup: { mode: 'flash', deck: 'mixed', scope: 'smart', count: '10', direction: 'mixed', group: 'all', topic: 'all' }
  };

  var storageOK = true;

  /* ---------------------------------------------------------------- *
   *  Utilities
   * ---------------------------------------------------------------- */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function hasJa(text) { return /[\u3040-\u30ff\u3400-\u9fff]/.test(String(text || '')); }
  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function pick(list) { return list[Math.floor(Math.random() * list.length)]; }
  function percent(part, total) { return total ? Math.round((part / total) * 100) : 0; }
  function dateKey(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  // "（お）てら" -> "てら", "バスケ / バスケットボール" -> "バスケ"
  function primaryJp(text) {
    return String(text || '')
      .split(' / ')[0]
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/\s+/g, '')
      .trim();
  }

  // "Tonkatsu (crumbed pork schnitzel)" -> "tonkatsu"
  function primaryEn(text) {
    return String(text || '')
      .replace(/[（(][^）)]*[）)]/g, '')
      .split(/ *\/ */)[0]
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function speakBtn(text, label) {
    if (!text) return '';
    return '<button type="button" class="icon-btn" data-action="speak" data-speak="' + esc(text) +
      '" aria-label="' + esc(label || 'Play audio') + '" title="' + esc(label || 'Play audio') + '">' + ICON.speak + '</button>';
  }

  function sourcesHtml(sources) {
    if (!sources || !sources.length) return '';
    return '<details class="sources"><summary>Sources</summary><ul>' +
      sources.map(function (s) {
        return '<li>' + esc(s.document) + (s.pages && s.pages.length ? ' · pp. ' + s.pages.join(', ') : '') + '</li>';
      }).join('') + '</ul></details>';
  }

  /* ---------------------------------------------------------------- *
   *  Storage, theme
   * ---------------------------------------------------------------- */

  function loadStore() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      if (raw.progress && typeof raw.progress === 'object') state.progress = raw.progress;
      if (raw.activity && typeof raw.activity === 'object') state.activity = raw.activity;
      if (raw.settings && typeof raw.settings === 'object') state.settings = Object.assign(state.settings, raw.settings);
    } catch (e) { /* ignore */ }
    try {
      localStorage.setItem('__t', '1');
      localStorage.removeItem('__t');
    } catch (e) { storageOK = false; }
  }

  function saveStore() {
    if (!storageOK) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        progress: state.progress, activity: state.activity, settings: state.settings
      }));
    } catch (e) { storageOK = false; }
  }

  function loadData() {
    state.error = null;
    Promise.all(['vocab.json', 'kanji.json', 'structures.json'].map(function (file) {
      return fetch(file, { cache: 'no-cache' }).then(function (res) {
        if (!res.ok) throw new Error(file + ' (HTTP ' + res.status + ')');
        return res.json();
      });
    })).then(function (results) {
      if (!Array.isArray(results[0]) || !Array.isArray(results[1]) || !Array.isArray(results[2])) {
        throw new Error('One of the data files is not a JSON array.');
      }
      normalise(results[0], results[1], results[2]);
      state.loaded = true;
      render();
    }).catch(function (err) {
      state.error = err;
      render();
    });
  }

  function normalise(vocab, kanji, structures) {
    state.items.vocab = vocab.map(function (entry) {
      var keys = Object.keys(entry || {}).filter(function (k) { return k.charAt(0) !== '$'; });
      if (!keys.length) return null;
      var en = keys[0];
      var jp = entry[en];
      if (typeof jp !== 'string') return null;
      return {
        deck: 'vocab', id: 'v:' + en, en: en, jp: jp,
        forms: { en: answerForms(en), jp: answerForms(jp) },
        type: entry.$type || null, nat: entry.$nat || null,
        play: entry.$play || null, num: typeof entry.$num === 'number' ? entry.$num : null
      };
    }).filter(Boolean);

    state.items.kanji = kanji.map(function (entry) {
      if (!entry || !entry.kanji) return null;
      var pron = entry.pronunciations || {};
      return {
        deck: 'kanji', id: 'k:' + entry.kanji, kanji: entry.kanji,
        meanings: entry.meanings || [],
        on: pron.on_yomi || [], kun: pron.kun_yomi || [],
        readings: pron.readings_in_content || [],
        entry: entry
      };
    }).filter(Boolean);

    state.items.structures = structures.map(function (entry) {
      if (!entry || !entry.id) return null;
      state.structuresById[entry.id] = entry;
      return { deck: 'structures', id: 's:' + entry.id, entry: entry };
    }).filter(Boolean);

    state.readings = StudyAnswers.readingIndex(state.items.kanji);
    poolCache = {};
    state.byType = {};
    state.items.vocab.forEach(function (item) {
      if (!item.type) return;
      (state.byType[item.type] = state.byType[item.type] || []).push(item);
    });
  }

  function allItems(deck) {
    if (deck === 'mixed') return state.items.vocab.concat(state.items.kanji, state.items.structures);
    return state.items[deck] || [];
  }

  function optionsFor(answer, poolValues, max) {
    max = max || 4;
    var out = [answer];
    var seen = Object.create(null);
    seen[answer.trim().toLowerCase()] = true;
    var candidates = shuffle(poolValues);
    for (var i = 0; i < candidates.length && out.length < max; i++) {
      var candidate = candidates[i];
      if (!candidate) continue;
      var key = candidate.trim().toLowerCase();
      if (seen[key]) continue;
      seen[key] = true;
      out.push(candidate);
    }
    return shuffle(out);
  }

  /* ---------------------------------------------------------------- *
   *  Sentence engine
   * ---------------------------------------------------------------- */

  var LANDMARKS = ['Temple', 'Castle', 'Shrine', 'Church', 'Large Buddha Statue', 'Atomic Bomb Dome', 'Library', 'Station', 'Park'];
  var OBJECTS = ['Book', 'Television', 'Souvenir', 'Newspaper', 'Magazine', 'Novel', 'Game', 'Musical instrument'];
  var MASS_TYPES = { sport: 1, activity: 1, food: 1, drink: 1, language: 1, colour_noun: 1, colour_adj: 1, song: 1 };
  var PROPER = { japan: 'Japan', australia: 'Australia', america: 'America', china: 'China', england: 'England', korea: 'Korea', germany: 'Germany', vietnam: 'Vietnam', france: 'France', india: 'India', russia: 'Russia', spain: 'Spain', singapore: 'Singapore', malaysia: 'Malaysia', pakistan: 'Pakistan', 'sri lanka': 'Sri Lanka', nepal: 'Nepal', jamaica: 'Jamaica', myanmar: 'Myanmar', bangladesh: 'Bangladesh', japanese: 'Japanese', english: 'English', 'atomic bomb dome': 'Atomic Bomb Dome', 'j-pop': 'J-Pop', 'k-pop': 'K-Pop', 'hip-hop': 'Hip-Hop', chinese: 'Chinese', korean: 'Korean', german: 'German', french: 'French' };

  var ADJ_BUCKETS = {
    person: {
      i: ['Bright / Cheerful', 'Kind / Gentle', 'Intelligent', 'Cool / Good looking', 'Interesting',
        'Enjoyable / Fun', 'Cute', 'Beautiful', 'Good', 'Busy'],
      na: ['Quiet', 'Famous', 'Healthy', 'Weird', 'Funny, Comedic', 'Pretty/Clean']
    },
    thing: {
      i: ['Big', 'Small', 'New', 'Old', 'Beautiful', 'Interesting', 'Cute', 'Good', 'Smelly', 'Expensive'],
      na: ['Quiet', 'Convenient', 'Pretty/Clean', 'Weird', 'Safe']
    },
    food: {
      i: ['Tasty/Delicious', 'Expensive', 'Good', 'Big', 'Small', 'New'],
      na: ['Fresh']
    },
    place: {
      i: ['Big', 'Old', 'New', 'Beautiful', 'Busy', 'Good'],
      na: ['Famous', 'Convenient', 'Bustling', 'Quiet', 'Safe', 'Pretty/Clean']
    }
  };

  function adjPool(bucket, kind, form) {
    var buckets = bucket === 'any' ? Object.keys(ADJ_BUCKETS) : [bucket];
    var names = [];
    buckets.forEach(function (b) {
      (((ADJ_BUCKETS[b] || {})[kind]) || []).forEach(function (n) {
        if (names.indexOf(n) === -1) names.push(n);
      });
    });
    return valuesOf(byNames(names), function (it) {
      var v = valueOf(it);
      if (form === 'neg') return { jp: iStem(v.jp) + 'くない', en: 'is not ' + v.en };
      if (form === 'looks') {
        return kind === 'i'
          ? { jp: looksStem(v.jp) + 'そう', en: 'looks ' + v.en }
          : { jp: v.jp + 'そう', en: 'looks ' + v.en };
      }
      return null;
    });
  }

  var poolCache = {};

  function byNames(names) {
    return names.map(function (n) {
      return state.items.vocab.filter(function (it) { return it.en === n; })[0];
    }).filter(Boolean);
  }

  function valueOf(item, over) {
    var v = {
      jp: primaryJp(item.jp),
      en: PROPER[primaryEn(item.en)] || primaryEn(item.en),
      item: item,
      type: item.type,
      num: item.num,
      nat: item.nat
    };
    if (over) Object.assign(v, over);
    return v;
  }

  function valuesOf(items, over) {
    return items.map(function (it) { return valueOf(it, over ? over(it) : null); });
  }

  function iStem(jp) {
    if (jp === 'いい') return 'よ';
    if (jp === 'かっこいい') return 'かっこよ';
    if (jp === 'あたまがいい') return 'あたまがよ';
    return jp.replace(/い$/, '');
  }

  function looksStem(jp) {
    if (jp === 'いい') return 'よさ';
    if (jp === 'かっこいい') return 'かっこよさ';
    if (jp === 'あたまがいい') return 'あたまがよさ';
    return iStem(jp);
  }

  function plural(en) {
    const irregular = { fish: 'fish', sheep: 'sheep', deer: 'deer', mouse: 'mice', person: 'people', child: 'children',
      parents: 'parents', twins: 'twins', siblings: 'siblings', sisters: 'sisters', comics: 'comics' };
    if (irregular[en]) return irregular[en];
    if (/(s|x|ch|sh)$/.test(en)) return en + 'es';
    if (/[^aeiou]y$/.test(en)) return en.slice(0, -1) + 'ies';
    return en + 's';
  }

  var UNCOUNTABLE = /^(rice|water|milk|money|food|music|homework|tea|sushi|candy|cake|bread|tempura|sashimi|curry|tofu|meat|udon|soba|ramen)$/;

  function isPluralEn(en) {
    return /s$/.test(en) && !UNCOUNTABLE.test(en) && !/(ss|us|is)$/.test(en);
  }

  function beVerb(v) { return isPluralEn(v.en) ? 'are' : 'is'; }

  function listPhrase(v) {
    if (v.type === 'song' && v.en === 'song') return 'songs';
    var countable = v.type === 'animal' || v.type === 'thing' || v.type === 'instrument' ||
      v.type === 'person' || v.type === 'family' || v.type === 'colour_noun';
    return countable ? plural(v.en) : v.en;
  }

  function thePhrase(v) {
    if (MASS_TYPES[v.type] || v.type === 'country' || v.type === 'locality') return v.en;
    return 'the ' + v.en;
  }

  function aPhrase(v) {
    if (MASS_TYPES[v.type]) return v.en;
    return (/^[aeiou]/i.test(v.en) ? 'an ' : 'a ') + v.en;
  }

  function placePhrase(v) {
    if (v.type === 'country') return v.en.charAt(0).toUpperCase() + v.en.slice(1);
    return v.type === 'locality' ? 'town' : 'the ' + v.en;
  }

  const activityPhrases = {
    'かいもの': ['go shopping', 'shop'], 'ダンス': ['dance', 'do dance'],
    'からて': ['do karate', 'practise karate', 'practice karate'],
    'けんどう': ['do kendo', 'practise kendo', 'practice kendo'],
    'しょどう': ['do calligraphy', 'practise calligraphy', 'practice calligraphy'],
    'カラオケ': ['do karaoke', 'sing karaoke'], 'べんきょう': ['study'],
    'れんしゅう': ['practise', 'practice'], 'サイクリング': ['go cycling', 'cycle', 'ride a bike'],
    'ジョギング': ['go jogging', 'jog']
  };

  function activityPhrase(value) {
    return value.action || activityPhrases[value.jp]?.[0] || (value.type === 'sport' ? 'play ' : 'do ') + value.en;
  }

  function comparative(en) {
    var map = {
      tasty: 'tastier', delicious: 'more delicious', cute: 'cuter', big: 'bigger', large: 'larger', small: 'smaller', little: 'smaller',
      new: 'newer', old: 'older', good: 'better', busy: 'busier', interesting: 'more interesting',
      beautiful: 'more beautiful', kind: 'kinder', cool: 'cooler', bright: 'brighter',
      expensive: 'more expensive', fun: 'more fun', smelly: 'smellier'
    };
    return map[en] || 'more ' + en;
  }

  function capitalise(text) { return text.charAt(0).toUpperCase() + text.slice(1); }

  function pool(name) {
    if (poolCache[name]) return poolCache[name];
    var adjMatch = /^adj:(\w+):(\w+):(\w+)$/.exec(name);
    if (adjMatch) {
      poolCache[name] = adjPool(adjMatch[1], adjMatch[2], adjMatch[3]);
      return poolCache[name];
    }
    var types = function (list) {
      var out = [];
      list.forEach(function (t) { out = out.concat(state.byType[t] || []); });
      return out;
    };
    var builders = {
      person: function () {
        return valuesOf(types(['person']).filter(function (it) {
          return it.en !== 'I' && it.en !== 'I, me, myself (male)';
        }));
      },
      family: function () { return valuesOf(types(['family'])); },
      animal: function () { return valuesOf(types(['animal'])); },
      thing: function () {
        return valuesOf(types(['thing', 'animal', 'food', 'drink', 'sport', 'activity', 'place',
          'instrument', 'song', 'event', 'person', 'family']));
      },
      likable: function () {
        return valuesOf(types(['animal', 'thing', 'food', 'drink', 'sport', 'activity', 'song',
          'instrument', 'place', 'event', 'person']));
      },
      physical: function () {
        return valuesOf(types(['thing', 'animal', 'food', 'instrument']));
      },
      reside: function () { return valuesOf(types(['locality', 'country'])); },
      object: function () { return valuesOf(byNames(OBJECTS)); },
      place: function () { return valuesOf(types(['place', 'locality'])); },
      place_live: function () { return valuesOf(types(['place', 'locality', 'country'])); },
      landmark: function () { return valuesOf(byNames(LANDMARKS)); },
      activity: function () { return valuesOf(types(['activity', 'sport'])); },
      food: function () { return valuesOf(types(['food'])); },
      drink: function () { return valuesOf(types(['drink'])); },
      instrument: function () { return valuesOf(types(['instrument'])); },
      song: function () { return valuesOf(types(['song'])); },
      item: function () { return valuesOf(types(['food', 'drink'])); },
      category: function () {
        return valuesOf(types(['animal', 'food', 'drink', 'sport', 'activity', 'place', 'song', 'instrument']));
      },
      adj_i_food: function () {
        return valuesOf(byNames(['Tasty/Delicious', 'Expensive', 'Good', 'Big', 'Small']));
      },
      subject_person: function () { return valuesOf(types(['person', 'family'])); },
      subject_thing: function () {
        return valuesOf(types(['animal', 'thing', 'instrument']).filter(function (it) { return !/comics/i.test(it.en); }));
      },
      subject_food: function () { return valuesOf(types(['food'])); },
      subject_place: function () { return valuesOf(types(['place', 'locality'])); },
      colour_target: function () { return valuesOf(types(['animal', 'thing', 'instrument'])); },
      preference: function () { return valuesOf(byNames(['Like', 'Dislike', 'Hate', 'Love (not romantically)'])); },
      country: function () { return valuesOf(types(['country'])); },
      day: function () { return valuesOf(types(['day'])); },
      day_rel: function () { return valuesOf(types(['day_relative'])); },
      age: function () {
        return valuesOf(types(['age']).filter(function (it) { return it.num && it.num < 30; }));
      },
      people: function () { return valuesOf(types(['counter_people'])); },
      number_small: function () {
        return valuesOf(types(['number']).filter(function (it) { return it.num >= 10 && it.num <= 1000; }));
      },
      year: function () {
        return valuesOf(types(['number']).filter(function (it) { return it.num >= 800 && it.num <= 2000; }));
      },
      colour: function () {
        return valuesOf(types(['colour_noun']), function (it) {
          var v = valueOf(it);
          return { jp: v.jp + 'の', en: v.en };
        }).concat(valuesOf(types(['colour_adj']), function (it) {
          var v = valueOf(it);
          return { jp: v.jp, en: v.en.replace(/ \(adjective\)$/, '') };
        }));
      }
    };
    poolCache[name] = builders[name] ? builders[name]() : [];
    return poolCache[name];
  }

  var META = {
    adjs: { name: 'Adjectives', types: ['sentence_pattern', 'grammar_formation'], cats: ['Identity and description', 'Adjective formations'] },
    verbs: { name: 'Activities', types: ['sentence_pattern', 'question_pattern'], cats: ['Activities and everyday verbs', 'Likes and dislikes'] },
    places: { name: 'Places', types: ['sentence_pattern', 'question_pattern'], cats: ['Existence, location and places'] },
    food: { name: 'Food', types: ['sentence_pattern', 'question_pattern'], cats: ['Food, ordering and prices'] },
    family: { name: 'Family', types: ['sentence_pattern', 'question_pattern'], cats: ['Family and counting people'] },
    questions: { name: 'Questions', types: ['question_pattern'], cats: [] }
  };

  function frameEn(name) {
    var s = state.structuresById[name];
    return s ? s.name : name.replace(/_/g, ' ');
  }

  function SUBJECT_VARIANTS(kind, form) {
    return ['person', 'thing', 'food', 'place'].map(function (bucket) {
      return { n: 'subject_' + bucket, a: 'adj:' + bucket + ':' + kind + ':' + form };
    });
  }

  function NOUN_VARIANTS(kind) {
    return ['thing', 'food'].map(function (bucket) {
      return { n: 'subject_' + bucket, a: 'adj:' + bucket + ':' + kind + ':base' };
    });
  }

  var FRAMES = [
    {
      id: 'i_adj', group: 'adjs', src: 'describe_with_i_adjective',
      jp: '[n]は [a]です。', variants: SUBJECT_VARIANTS('i', 'base'), blank: 'a',
      en: function (v) { return capitalise(thePhrase(v.n)) + ' ' + beVerb(v.n) + ' ' + v.a.en + '.'; }
    },
    {
      id: 'na_adj', group: 'adjs', src: 'describe_with_na_adjective',
      jp: '[n]は [a]です。', variants: SUBJECT_VARIANTS('na', 'base'), blank: 'a',
      en: function (v) { return capitalise(thePhrase(v.n)) + ' ' + beVerb(v.n) + ' ' + v.a.en + '.'; }
    },
    {
      id: 'i_adj_neg', group: 'adjs', src: 'i_adjective_negative',
      jp: '[n]は [a]です。', variants: SUBJECT_VARIANTS('i', 'neg'), blank: 'a',
      en: function (v) { return capitalise(thePhrase(v.n)) + ' ' + v.a.en + '.'; }
    },
    {
      id: 'i_adj_looks', group: 'adjs', src: 'looks_i_adjective',
      jp: '[n]は [a]です。', variants: SUBJECT_VARIANTS('i', 'looks'), blank: 'a',
      en: function (v) { return capitalise(thePhrase(v.n)) + ' ' + v.a.en + '.'; }
    },
    {
      id: 'na_adj_looks', group: 'adjs', src: 'looks_na_adjective',
      jp: '[n]は [a]です。', variants: SUBJECT_VARIANTS('na', 'looks'), blank: 'a',
      en: function (v) { return capitalise(thePhrase(v.n)) + ' ' + v.a.en + '.'; }
    },
    {
      id: 'i_adj_noun', group: 'adjs', src: 'i_adjective_before_noun',
      jp: 'これは [a] [n]です。', variants: NOUN_VARIANTS('i'), blank: 'a',
      en: function (v) { return 'This is ' + aPhrase({ en: v.a.en, type: 'adj' }) + ' ' + v.n.en + '.'; }
    },
    {
      id: 'na_adj_noun', group: 'adjs', src: 'na_adjective_before_noun',
      jp: 'これは [a]な [n]です。', variants: NOUN_VARIANTS('na'), blank: 'a',
      en: function (v) { return 'This is ' + aPhrase({ en: v.a.en, type: 'adj' }) + ' ' + v.n.en + '.'; }
    },
    {
      id: 'colour_noun', group: 'adjs', src: 'colour_before_noun',
      jp: '[c][n]が すきです。', slots: { n: 'colour_target', c: 'colour' }, blank: 'c',
      en: function (v) { return 'I like the ' + v.c.en + ' ' + v.n.en + '.'; }
    },
    {
      id: 'comparative', group: 'adjs', src: 'comparative_yori',
      jp: '[a]は [b]より [c]です。', slots: { a: 'item', b: 'item', c: 'adj_i_food' }, blank: 'c',
      en: function (v) {
        return capitalise(thePhrase(v.a)) + ' ' + beVerb(v.a) + ' ' + comparative(v.c.en) + ' than ' + thePhrase(v.b) + '.';
      }
    },
    {
      id: 'preference', group: 'verbs', src: 'preference_statement',
      jp: '[n]が [p]です。', slots: { n: 'likable', p: 'preference' }, blank: 'n',
      en: function (v) { return 'I ' + v.p.en + ' ' + listPhrase(v.n) + '.'; }
    },
    {
      id: 'preference_q', group: 'verbs', src: 'preference_yes_no_question',
      jp: '[n]が すきですか。', slots: { n: 'likable' }, blank: 'n',
      en: function (v) { return 'Do you like ' + listPhrase(v.n) + '?'; }
    },
    {
      id: 'what_kind', group: 'verbs', src: 'what_kind_do_you_like',
      jp: 'どんな [n]が すきですか。', slots: { n: 'category' }, blank: 'n',
      en: function (v) { return 'What kind of ' + listPhrase(v.n) + ' do you like?'; }
    },
    {
      id: 'activity', group: 'verbs', src: 'activity_shimasu_statement',
      jp: '[x]を します。', slots: { x: 'activity' }, blank: 'x',
      en: function (v) { return 'I ' + activityPhrase(v.x) + '.'; }
    },
    {
      id: 'activity_neg', group: 'verbs', src: 'activity_shimasu_negative',
      jp: '[x]を しません。', slots: { x: 'activity' }, blank: 'x',
      en: function (v) { return 'I do not ' + activityPhrase(v.x) + '.'; }
    },
    {
      id: 'activity_q', group: 'verbs', src: 'activity_shimasu_question',
      jp: '[x]を しますか。', slots: { x: 'activity' }, blank: 'x',
      en: function (v) { return 'Do you ' + activityPhrase(v.x) + '?'; }
    },
    {
      id: 'eat', group: 'food', src: 'eat_something',
      jp: '[f]を たべます。', slots: { f: 'food' }, blank: 'f',
      en: function (v) { return 'I eat ' + v.f.en + '.'; }
    },
    {
      id: 'drink', group: 'food', src: 'drink_something',
      jp: '[d]を のみます。', slots: { d: 'drink' }, blank: 'd',
      en: function (v) { return 'I drink ' + v.d.en + '.'; }
    },
    {
      id: 'instrument', group: 'verbs', src: 'play_an_instrument',
      jp: '[i]を [pv]。', slots: { i: 'instrument' }, blank: 'i',
      en: function (v) { return 'I play the ' + v.i.en + '.'; }
    },
    {
      id: 'sing', group: 'verbs', src: 'sing_something',
      jp: '[s]を うたいます。', slots: { s: 'song' }, blank: 's',
      en: function (v) { return 'I sing ' + (v.s.en === 'song' ? 'a song' : v.s.en) + '.'; }
    },
    {
      id: 'go_to', group: 'places', src: 'go_to_place_or_activity',
      jp: '[p]に いきます。', slots: { p: 'place' }, blank: 'p',
      en: function (v) { return 'I go to ' + placePhrase(v.p) + '.'; }
    },
    {
      id: 'live_in', group: 'places', src: 'live_in_a_place',
      jp: '[p]に すんでいます。', slots: { p: 'reside' }, blank: 'p',
      en: function (v) { return 'I live in ' + placePhrase(v.p) + '.'; }
    },
    {
      id: 'there_thing', group: 'places', src: 'inanimate_at_place_statement',
      jp: '[p]に [o]が あります。', slots: { p: 'place', o: 'object' }, blank: 'o',
      en: function (v) { return 'There is ' + aPhrase(v.o) + ' at ' + placePhrase(v.p) + '.'; }
    },
    {
      id: 'there_animal', group: 'places', src: 'animate_at_place_statement',
      jp: '[p]に [a]が います。', slots: { p: 'place', a: 'animal' }, blank: 'a',
      en: function (v) { return 'There is ' + aPhrase(v.a) + ' at ' + placePhrase(v.p) + '.'; }
    },
    {
      id: 'famous_for', group: 'places', src: 'famous_for_statement',
      jp: '[p]は [l]で ゆうめいです。', slots: { p: 'reside', l: 'landmark' }, blank: 'l',
      en: function (v) { return capitalise(placePhrase(v.p)) + ' is famous for ' + thePhrase(v.l) + '.'; }
    },
    {
      id: 'built', group: 'places', src: 'built_in_year',
      jp: '[p]は [y]ねん に できました。', slots: { p: 'landmark', y: 'year' }, blank: 'y',
      en: function (v) { return capitalise(thePhrase(v.p)) + ' was built in ' + v.y.num + '.'; }
    },
    {
      id: 'price_q', group: 'food', src: 'price_question',
      jp: '[i]は いくらですか。', slots: { i: 'item' }, blank: 'i',
      en: function (v) { return 'How much ' + beVerb(v.i) + ' ' + thePhrase(v.i) + '?'; }
    },
    {
      id: 'price', group: 'food', src: 'price_statement',
      jp: '[i]は [n]えん です。', slots: { i: 'item', n: 'number_small' }, blank: 'n',
      en: function (v) { return capitalise(thePhrase(v.i)) + ' ' + beVerb(v.i) + ' ' + v.n.num + ' yen.'; }
    },
    {
      id: 'order', group: 'food', src: 'choose_an_item',
      jp: '[i]に します。', slots: { i: 'item' }, blank: 'i',
      en: function (v) { return "I'll have " + thePhrase(v.i) + '.'; }
    },
    {
      id: 'request', group: 'food', src: 'request_item_kudasai',
      jp: '[i]を ください。', slots: { i: 'item' }, blank: 'i',
      en: function (v) { return capitalise(thePhrase(v.i)) + ', please.'; }
    },
    {
      id: 'request2', group: 'food', src: 'request_item_onegaishimasu',
      jp: '[i]おねがいします。', slots: { i: 'item' }, blank: 'i',
      en: function (v) { return 'May I have ' + thePhrase(v.i) + ', please?'; }
    },
    {
      id: 'nationality', group: 'family', src: 'nationality_statement',
      jp: '[c]じん です。', slots: { c: 'country' }, blank: 'c',
      en: function (v) { return 'I am ' + (v.c.nat || v.c.en) + '.'; }
    },
    {
      id: 'age', group: 'family', src: 'age_statement',
      jp: 'わたしは [a]です。', slots: { a: 'age' }, blank: 'a',
      en: function (v) { return 'I am ' + v.a.num + ' years old.'; }
    },
    {
      id: 'family_size', group: 'family', src: 'family_size_answer',
      jp: 'かぞくは [n]です。', slots: { n: 'people' }, blank: 'n',
      en: function (v) {
        return v.n.num === 1 ? 'There is 1 person in my family.' : 'There are ' + v.n.num + ' people in my family.';
      }
    },
    {
      id: 'day_q', group: 'family', src: 'day_of_week_question_present',
      jp: '[d]は なんようびですか。', slots: { d: 'day_rel' }, blank: 'd',
      en: function (v) { return 'What day of the week is it ' + v.d.en + '?'; }
    },
    {
      id: 'day_plan_q', group: 'questions', src: 'what_do_on_a_day',
      jp: '[d]に なにを しますか。', slots: { d: 'day' }, blank: 'd',
      en: function (v) { return 'What do you do on ' + capitalise(v.d.en) + '?'; }
    },
    {
      id: 'day_activity_q', group: 'questions', src: 'what_day_do_activity',
      jp: 'なんようびに [x]を しますか。', slots: { x: 'activity' }, blank: 'x',
      en: function (v) { return 'On what day do you ' + activityPhrase(v.x) + '?'; }
    }
  ];

  function fillFrame(template, values, blankSlot) {
    return template.replace(/\[([a-z]+)\]/g, function (token, name) {
      if (name === blankSlot) return '<span class="fill">＿＿</span>';
      var v = values[name];
      return v ? (blankSlot ? esc(v.jp) : v.jp) : token;
    });
  }

  var FALLBACK_POOLS = { day_rel: 'day', age: 'people', people: 'age', adj_i_food: 'adj:any:i:base' };

  function fallbackPool(poolName) {
    if (FALLBACK_POOLS[poolName]) return FALLBACK_POOLS[poolName];
    var adj = /^adj:(\w+):(\w+):(\w+)$/.exec(poolName);
    if (adj) return 'adj:any:' + adj[2] + ':' + adj[3];
    return null;
  }

  function framePool(group, exam = false) {
    return FRAMES.filter(frame => (!exam || !['built', 'famous_for'].includes(frame.id)) &&
      (group === 'all' || frame.group === group));
  }

  function examSlot(frame, name, slot, values) {
    if (slot === 'subject_person') {
      return values.filter(value => !['わたし', 'ぼく', 'みなさん'].includes(value.jp) &&
        !['parents', 'siblings', 'sisters', 'twins'].includes(value.en));
    }
    if (slot === 'place' || slot === 'reside') return values.filter(value => value.en !== 'place');
    if (slot === 'instrument') return values.filter(value => value.item.play);
    if (slot === 'colour') return values.filter(value => !['color', 'rainbow'].includes(value.en));
    if (slot === 'category') return values.filter(value => ['さかな', 'どうぶつ', 'スポーツ', 'たべもの', 'のみもの', 'うた', 'がっき'].includes(value.jp));
    if (slot === 'activity') return values.filter(value => value.type === 'sport' || activityPhrases[value.jp]);
    if (slot === 'likable') return values.filter(value => value.type !== 'person' && value.type !== 'activity');
    if (frame.id.endsWith('_noun') && name === 'n') return values.filter(value => !isPluralEn(value.en));
    return values;
  }

  function buildSentenceCard(frame, direction) {
    var slots = frame.variants ? pick(frame.variants) : frame.slots;
    var values = {};
    var ok = true;
    Object.keys(slots).forEach(function (slotName) {
      var poolName = slots[slotName];
      var list = direction ? examSlot(frame, slotName, poolName, pool(poolName)) : pool(poolName);
      if (!list.length) { ok = false; return; }
      values[slotName] = pick(list);
    });
    if (!ok) return null;

    if (frame.id === 'instrument') {
      values.pv = { jp: values.i.item.play || 'ひきます', en: '' };
    }
    if (frame.id === 'comparative' && values.a.item === values.b.item) {
      var other = pick(pool('item').filter(function (v) { return v.item !== values.a.item; }));
      if (other) values.b = other;
    }

    const jp = fillFrame(frame.jp, values, null);
    const english = frame.en(values);
    const info = state.structuresById[frame.src];
    const detailHtml = '<span lang="ja">' + esc(jp) + '</span><br>' + esc(english) +
      '<br><small>' + esc(info?.formation || frameEn(frame.src)) + '</small>';
    if (direction) {
      const promptJa = direction === 'jp2en';
      return {
        kind: 'translation',
        label: promptJa ? 'Translate into English' : 'Translate into Japanese',
        prompt: promptJa ? jp : english,
        promptJa,
        promptClass: 'sentence',
        direction,
        answer: promptJa ? english : jp,
        speech: jp,
        mark: sentenceMarker(frame, values, direction),
        detailHtml
      };
    }

    var target = values[frame.blank];
    var poolName = slots[frame.blank];
    var distractorPool = pool(poolName).map(function (v) { return v.jp; });
    var fallback = distractorPool.length < 5 ? fallbackPool(poolName) : null;
    if (fallback) {
      distractorPool = distractorPool.concat(pool(fallback).map(function (v) { return v.jp; }));
    }
    var distractors = optionsFor(target.jp, distractorPool);
    var prompt = fillFrame(frame.jp, values, frame.blank);

    return {
      kind: 'sentence',
      itemId: null,
      label: 'Sentence · ' + META[frame.group].name,
      prompt: prompt,
      clue: english,
      promptJa: true,
      promptClass: 'sentence',
      options: distractors,
      correctIndex: Math.max(0, distractors.indexOf(target.jp)),
      answer: jp,
      speech: jp,
      detailHtml
    };
  }

  /* ---------------------------------------------------------------- *
   *  Cards for the other decks
   * ---------------------------------------------------------------- */

  function vocabCard(item, direction) {
    var dir = direction === 'mixed' ? (Math.random() < 0.5 ? 'en2jp' : 'jp2en') : direction;
    var front = dir === 'en2jp' ? item.en : item.jp;
    var back = dir === 'en2jp' ? item.jp : item.en;
    return {
      kind: 'vocab',
      itemId: item.id,
      label: dir === 'en2jp' ? 'English → 日本語' : '日本語 → English',
      prompt: front,
      promptJa: hasJa(front),
      promptClass: '',
      answer: back,
      direction: dir,
      speech: item.jp,
      detailHtml: '<span lang="ja">' + esc(item.jp) + '</span> — ' + esc(item.en)
    };
  }

  function kanjiCard(item) {
    var meaning = item.meanings.join(' / ');
    var roll = Math.random();
    var detail = '<span class="jp" style="font-family:var(--serif)">' + esc(item.kanji) + '</span> — ' + esc(meaning) +
      '<br>On: ' + esc(item.on.join('・') || '—') + ' · Kun: ' + esc(item.kun.join('・') || '—');

    if (roll < 0.5 || !item.on.length) {
      var meaningPool = state.items.kanji.filter(function (x) { return x.id !== item.id; })
        .map(function (x) { return x.meanings.join(' / '); });
      var meanings = optionsFor(meaning, meaningPool);
      return {
        kind: 'kanji', itemId: item.id, label: 'Kanji · meaning',
        prompt: item.kanji, promptJa: true, promptClass: 'glyph',
        options: meanings, correctIndex: Math.max(0, meanings.indexOf(meaning)),
        answer: meaning, speech: item.on[0] || item.kun[0], detailHtml: detail
      };
    }
    if (roll < 0.78) {
      var kanjiPool = state.items.kanji.filter(function (x) { return x.id !== item.id; })
        .map(function (x) { return x.kanji; });
      var kanjiOptions = optionsFor(item.kanji, kanjiPool);
      return {
        kind: 'kanji', itemId: item.id, label: 'Meaning · kanji',
        prompt: meaning, promptJa: false, promptClass: 'small',
        options: kanjiOptions, correctIndex: Math.max(0, kanjiOptions.indexOf(item.kanji)),
        answer: item.kanji, speech: item.on[0] || item.kun[0], detailHtml: detail
      };
    }
    var reading = item.on[0];
    var readingPool = state.items.kanji.filter(function (x) { return x.id !== item.id && x.on.length; })
      .map(function (x) { return x.on[0]; });
    var readings = optionsFor(reading, readingPool);
    return {
      kind: 'kanji', itemId: item.id, label: 'Kanji · on-yomi',
      prompt: item.kanji, promptJa: true, promptClass: 'glyph',
      options: readings, correctIndex: Math.max(0, readings.indexOf(reading)),
      answer: reading, speech: item.on[0] || item.kun[0], detailHtml: detail
    };
  }

  function structureCard(item) {
    var s = item.entry;
    var patternFirst = Math.random() < 0.5;
    var english = s.english_template || s.name;
    var example = s.example && s.example.japanese
      ? '<span lang="ja">' + esc(s.example.japanese) + '</span> — ' + esc(s.example.english)
      : '';
    var detail = '<span lang="ja">' + esc(s.pattern) + '</span><br>' + esc(english) +
      (example ? '<br>' + example : '') + '<br><small>' + esc(s.formation) + '</small>';

    var shared = state.items.structures.filter(function (x) {
      return (x.entry.english_template || x.entry.name) === english;
    }).length > 1;

    if (patternFirst || shared) {
      var englishPool = state.items.structures.filter(function (x) { return x.id !== item.id; })
        .map(function (x) { return x.entry.english_template || x.entry.name; });
      var englishOptions = optionsFor(english, englishPool);
      return {
        kind: 'structure', itemId: item.id, label: 'Pattern · meaning',
        prompt: s.pattern, promptJa: hasJa(s.pattern), promptClass: 'small',
        options: englishOptions, correctIndex: Math.max(0, englishOptions.indexOf(english)),
        answer: english, speech: s.example && s.example.japanese, detailHtml: detail
      };
    }
    var patternPool = state.items.structures.filter(function (x) { return x.id !== item.id; })
      .map(function (x) { return x.entry.pattern; });
    var patternOptions = optionsFor(s.pattern, patternPool);
    return {
      kind: 'structure', itemId: item.id, label: 'Meaning · pattern',
      prompt: english, promptJa: false, promptClass: 'small',
      options: patternOptions, correctIndex: Math.max(0, patternOptions.indexOf(s.pattern)),
      answer: s.pattern, speech: s.example && s.example.japanese, detailHtml: detail
    };
  }

  const icons = {
    home: '<path d="m3 10 9-7 9 7v10H3z"/><path d="M9 20v-6h6v6"/>',
    practice: '<path d="m13 2-9 12h7l-1 8 10-12h-7z"/>',
    book: '<path d="M12 6c-3-2-6-2-10-2v15c4 0 7 0 10 2 3-2 6-2 10-2V4c-4 0-7 0-10 2v15"/>',
    kanji: '<path d="M3 5h12m-6-3v3m4 0c0 6-4 10-10 13m3-9c1 4 3 7 7 9m0 3 4-10 4 10m-7-3h6"/>',
    grammar: '<path d="M20 15a3 3 0 0 1-3 3H8l-5 3V6a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3zM7 8h9M7 12h6"/>',
    saved: '<path d="M6 4h12v17l-6-4-6 4z"/>',
    chart: '<path d="M3 3v18h18M8 16v-4m5 4V6m5 10V9"/>',
    flame: '<path d="M12 22a7 7 0 0 0 6-11c0 3-3 4-3 4 1-5-1-9-5-12 1 4-1 6-3 9-4 6 0 10 5 10z"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><path d="M12 12h.01"/>',
    play: '<path d="m8 5 11 7-11 7z"/>',
    chevron: '<path d="m9 5 7 7-7 7"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    search: '<circle cx="10.5" cy="10.5" r="6"/><path d="m15 15 5 5"/>',
    cards: '<rect x="7" y="4" width="13" height="15" rx="2"/><path d="M4 8v12a2 2 0 0 0 2 2h10M10 9h7m-7 4h4"/>',
    quiz: '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M8 9h.01M11 9h5m-8 5h.01M11 14h5"/>',
    pen: '<path d="m4 16 11-11 4 4L8 20H4zm9-9 4 4"/>',
    headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3M4 14h4v6H6a2 2 0 0 1-2-2zm16 0h-4v6h2a2 2 0 0 0 2-2z"/>',
    moon: '<path d="M20 15A8.5 8.5 0 0 1 9 4a8.5 8.5 0 1 0 11 11Z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>'
  };

  function icon(name) {
    return '<svg class="line-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons[name] + '</svg>';
  }

  const navGroups = [
    { label: 'Study', links: [['home', 'Overview', 'home'], ['study', 'Practice', 'practice'], ['progress', 'Progress', 'chart']] },
    { label: 'Library', links: [['vocab', 'Vocabulary', 'book'], ['kanji', 'Kanji', 'kanji'], ['grammar', 'Grammar', 'grammar'], ['saved', 'Saved cards', 'saved']] }
  ];
  const deckInfo = {
    vocab: { icon: 'book', colour: 'purple', symbol: 'あ', description: 'Words and everyday phrases', route: 'vocab' },
    kanji: { icon: 'kanji', colour: 'green', symbol: '漢', description: 'Characters, meanings and readings', route: 'kanji' },
    structures: { icon: 'grammar', colour: 'orange', symbol: '文', description: 'Patterns and example sentences', route: 'grammar' }
  };
  const modes = {
    flash: ['Flashcards', 'Recall and self-grade', 'cards'],
    quiz: ['Multiple choice', 'Pick the matching answer', 'quiz'],
    exam: ['Exam translation', 'Translate a full sentence from memory', 'pen'],
    typed: ['Typed vocabulary', 'Recall a word or phrase from memory', 'book'],
    listen: ['Listening', 'Hear Japanese and pick the meaning', 'headphones']
  };
  const vocabTopics = {
    animals: ['Animals', 'animal'],
    food: ['Food & drink', 'food', 'drink'],
    people: ['People & family', 'person', 'family'],
    numbers: ['Numbers & counters', 'number', 'age', 'counter_people', 'money_unit'],
    places: ['Countries, languages & places', 'place', 'country', 'language', 'locality'],
    activities: ['Activities, sports & music', 'activity', 'sport', 'instrument', 'song'],
    descriptions: ['Adjectives & colours', 'adj_i', 'adj_na', 'colour_noun', 'colour_adj'],
    time: ['Days, time & events', 'day', 'day_relative', 'time', 'event'],
    verbs: ['Verbs & preferences', 'verb', 'preference'],
    objects: ['Objects', 'thing'],
    expressions: ['Questions & expressions', 'question', null]
  };
  const scopes = { smart: 'Due + new', due: 'Due only', new: 'New', tricky: 'Tricky', saved: 'Saved', all: 'All cards' };

  function usesVocabulary(mode) {
    return mode === 'typed' || mode === 'listen';
  }

  function effectiveDeck(config) {
    if (config.mode === 'exam') return 'sentences';
    return usesVocabulary(config.mode) ? 'vocab' : config.deck;
  }

  function inTopic(item, topic) {
    if (topic === 'all') return true;
    if (item.deck === 'vocab') return Boolean(vocabTopics[topic]?.slice(1).includes(item.type));
    return item.deck === 'structures' && item.entry.category === topic;
  }

  function nextReview(progress) {
    if (Number.isFinite(progress.due)) return progress.due;
    const legacy = [0, 0, 1, 2, 4, 7];
    return (progress.t || 0) + (legacy[progress.b] ?? 0) * DAY;
  }

  function isDue(item) {
    const progress = state.progress[item.id];
    return Boolean(progress && Date.now() >= nextReview(progress));
  }

  function isTricky(item) {
    const progress = state.progress[item.id];
    return Boolean(progress && (progress.missed ?? (progress.b === 1 && Boolean(progress.w))));
  }

  function isSaved(id) {
    return state.settings.saved.includes(id);
  }

  function recordAnswer(id, correct) {
    const now = Date.now();
    const today = dateKey(new Date(now));
    if (id) {
      const progress = state.progress[id] || { b: 0, c: 0, w: 0 };
      if (correct) {
        const last = progress.t ? dateKey(new Date(progress.t)) : '';
        if (!progress.b || progress.missed || today !== last && now >= nextReview(progress)) {
          progress.b = Math.min(INTERVALS.length - 1, (progress.b || 0) + 1);
          progress.due = now + INTERVALS[progress.b] * DAY;
          progress.t = now;
        }
        progress.c = (progress.c || 0) + 1;
      } else {
        progress.b = 0;
        progress.due = now + 10 * 60 * 1000;
        progress.t = now;
        progress.w = (progress.w || 0) + 1;
      }
      progress.missed = !correct;
      state.progress[id] = progress;
    }
    state.activity[today] = (state.activity[today] || 0) + 1;
    saveStore();
  }

  function deckStats(deck) {
    const items = allItems(deck);
    const stats = { total: items.length, seen: 0, due: 0, retained: 0, correct: 0, missed: 0 };
    for (const item of items) {
      const progress = state.progress[item.id];
      if (!progress) continue;
      stats.seen++;
      stats.due += Number(isDue(item));
      stats.retained += Number(progress.b >= 4);
      stats.correct += progress.c || 0;
      stats.missed += progress.w || 0;
    }
    return stats;
  }

  function todayCount() {
    return state.activity[dateKey(new Date())] || 0;
  }

  function streakCount() {
    const day = new Date();
    if (!todayCount()) day.setDate(day.getDate() - 1);
    let count = 0;
    while (state.activity[dateKey(day)]) {
      count++;
      day.setDate(day.getDate() - 1);
    }
    return count;
  }

  function meter(value, total, label) {
    return '<progress class="meter" value="' + Math.min(value, total) + '" max="' + Math.max(1, total) +
      '" aria-label="' + esc(label) + '"></progress>';
  }

  function queuedItems(config) {
    const items = allItems(effectiveDeck(config)).filter(item => inTopic(item, config.topic));
    const due = items.filter(isDue).sort((a, b) => nextReview(state.progress[a.id]) - nextReview(state.progress[b.id]));
    const fresh = items.filter(item => !state.progress[item.id]);
    switch (config.scope) {
      case 'due': return due;
      case 'new': return shuffle(fresh);
      case 'tricky': return shuffle(items.filter(isTricky));
      case 'saved': return shuffle(items.filter(item => isSaved(item.id)));
      case 'all': return shuffle(items);
      default: return due.concat(shuffle(fresh));
    }
  }

  function answerKey(value) {
    return value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
  }

  function answerForms(value) {
    const forms = value.split(/[\/／]/).flatMap(part => [
      part, part.replace(/[（(][^）)]*[）)]/g, ''), part.replace(/[（）()]/g, '')
    ]);
    return new Set([value, ...forms].map(answerKey).filter(Boolean));
  }

  function vocabularyChoices(card, item) {
    const isJapanese = card.direction === 'en2jp';
    const prompt = isJapanese ? 'en' : 'jp';
    const answer = isJapanese ? 'jp' : 'en';
    const prompts = item.forms[prompt];
    const accepted = new Set();
    const options = [];
    for (const peer of state.items.vocab) {
      const samePrompt = [...peer.forms[prompt]].some(form => prompts.has(form));
      if (samePrompt) {
        for (const form of peer.forms[answer]) accepted.add(form);
      } else {
        options.push(peer);
      }
    }
    const distractors = options.filter(peer => ![...peer.forms[answer]].some(form => accepted.has(form)));
    const related = item.type ? distractors.filter(peer => peer.type === item.type) : [];
    const pool = related.length >= 3 ? related : distractors;
    card.options = optionsFor(card.answer, pool.map(peer => peer[answer]));
    card.correctIndex = card.options.indexOf(card.answer);
  }

  const firstPersonFrames = new Set(['colour_noun', 'preference', 'activity', 'activity_neg', 'eat', 'drink',
    'instrument', 'sing', 'go_to', 'live_in', 'order', 'nationality', 'age']);
  const secondPersonFrames = new Set(['preference_q', 'what_kind', 'activity_q', 'day_plan_q', 'day_activity_q']);

  function englishSlot(value) {
    if (!value.item || value.num != null) return [value];
    const base = primaryEn(value.item.en);
    const words = StudyAnswers.englishWords(value.item.en);
    const variants = words.map(word => ({ ...value, en: value.en.toLowerCase().includes(base) && base
      ? value.en.replace(new RegExp(base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), word) : value.en }));
    const actions = activityPhrases[value.jp]?.map(action => ({ ...value, action })) || [];
    return [value, ...variants, ...actions];
  }

  function englishRephrasings(frame, values, model) {
    switch (frame.id) {
      case 'preference': return [model.replace(/^I dislike /, 'I do not like ')];
      case 'what_kind': return [model.replace('What kind of ', 'What type of ')];
      case 'there_thing':
      case 'there_animal': return [model.replace(' at ', ' in ')];
      case 'live_in': return [model.replace('I live ', 'I reside ')];
      case 'price_q': return [
        'How much ' + (beVerb(values.i) === 'are' ? 'do ' : 'does ') + thePhrase(values.i) + ' cost?',
        'What is the price of ' + thePhrase(values.i) + '?'
      ];
      case 'price': return [model.replace(/ (is|are) /, beVerb(values.i) === 'are' ? ' cost ' : ' costs ')];
      case 'request':
      case 'request2': return ['May', 'Can', 'Could'].flatMap(word => [
        word + ' I have ' + thePhrase(values.i) + ' please?',
        word + ' I have ' + thePhrase(values.i) + '?',
        'Please give me ' + thePhrase(values.i),
        thePhrase(values.i) + ', please'
      ]);
      case 'order': return ['I would like ', 'I will choose ', 'I will take '].map(start => start + thePhrase(values.i));
      case 'age': return [model.replace(' years old', '')];
      case 'family_size': return [
        'My family has ' + values.n.num + (values.n.num === 1 ? ' person' : ' people'),
        'There ' + (values.n.num === 1 ? 'is ' : 'are ') + values.n.num + (values.n.num === 1 ? ' member' : ' members') + ' in my family'
      ];
      case 'day_q': return [model.replace(' of the week', '')];
      case 'day_plan_q': return ['On ' + values.d.en + ', what do you do?'];
      case 'day_activity_q': return ['What day do you ' + activityPhrase(values.x) + '?'];
      default: return [];
    }
  }

  function englishSentenceForms(frame, values) {
    let combinations = [{}];
    for (const [key, value] of Object.entries(values)) {
      combinations = combinations.flatMap(parts => englishSlot(value).map(option => ({ ...parts, [key]: option })));
    }
    return new Set(combinations.flatMap(parts => {
      const model = frame.en(parts);
      return [model, ...englishRephrasings(frame, parts, model)];
    }).map(StudyAnswers.englishKey));
  }

  function japanNumber(value) {
    const digits = '〇一二三四五六七八九';
    return String(value).split('').reverse().map((digit, place) =>
      Number(digit) ? (digit === '1' && place ? '' : digits[digit]) + ['', '十', '百', '千'][place] : ''
    ).reverse().join('');
  }

  function itemJapaneseForms(item, surface) {
    const forms = [surface ?? item.jp];
    const base = primaryJp(item.jp);
    const sources = StudyAnswers.splitForms(item.jp).filter(variant => !/[()（）\/／]/.test(variant));
    for (const variant of sources) {
      if (surface == null || surface === base) forms.push(variant);
      else if (surface.startsWith(base)) forms.push(variant + surface.slice(base.length));
    }
    if (item.type === 'colour_noun' && surface?.endsWith('の')) {
      const adjectival = { 'あか': 'あかい', 'あお': 'あおい', 'しろ': 'しろい', 'きいろ': 'きいろい', 'くろ': 'くろい' };
      if (adjectival[base]) forms.push(adjectival[base]);
    }
    if (item.type === 'colour_adj' && surface) forms.push(surface.slice(0, -1) + 'の');
    const suffixes = { age: ['さい', '歳', '才'], counter_people: ['にん', '人'], number: [''] };
    if (item.num >= 1 && item.num <= 9999 && suffixes[item.type] && (surface == null || surface === base)) {
      for (const suffix of suffixes[item.type]) forms.push(item.num + suffix, japanNumber(item.num) + suffix);
    }
    return [...new Set(forms)];
  }

  function japaneseSlot(value) {
    if (!value.item) return StudyAnswers.spellings(value.jp, StudyAnswers.literalSpellings);
    const item = value.item;
    const options = {
      readingIndex: state.readings,
      adjective: ['adj_i', 'adj_na'].includes(item.type),
      colour: ['colour_noun', 'colour_adj'].includes(item.type)
    };
    return '(?:' + itemJapaneseForms(item, value.jp).map(form => StudyAnswers.japaneseWord(form, options)).join('|') + ')';
  }

  function japaneseFramePatterns(frame, values) {
    const templates = [frame.jp];
    switch (frame.id) {
      case 'i_adj_neg': templates.push('[n]は [a]。'); break;
      case 'go_to': templates.push('[p]へ いきます。'); break;
      case 'there_thing': templates.push('[o]は [p]に あります。'); break;
      case 'there_animal': templates.push('[a]は [p]に います。'); break;
      case 'request':
      case 'request2': templates.push('[i]を おねがいします。', '[i]を ください。', '[i] ください。'); break;
      case 'age': templates.push('ぼくは [a]です。', '[a]です。'); break;
      case 'preference':
        if (values.p.jp === 'きらい') templates.push('[n]が すきじゃないです。', '[n]が すきではありません。');
        break;
      case 'family_size': templates.push('わたしの かぞくは [n]です。', 'かぞくは [n] います。'); break;
    }
    const subject = firstPersonFrames.has(frame.id) && frame.id !== 'age' ? '(?:わたしは|私は|ぼくは|僕は)?' :
      secondPersonFrames.has(frame.id) ? '(?:あなたは)?' : '';
    return templates.map(template => {
      const words = template.split(/\[([a-z]+)\]/);
      const pattern = words.map((word, index) => index % 2 ? japaneseSlot(values[word]) :
        StudyAnswers.spellings(word, StudyAnswers.literalSpellings)).join('');
      return subject + pattern;
    });
  }

  function sentenceMarker(frame, values, direction) {
    if (direction === 'jp2en') {
      const accepted = englishSentenceForms(frame, values);
      return answer => accepted.has(StudyAnswers.englishKey(answer));
    }
    const pattern = new RegExp('^(?:' + japaneseFramePatterns(frame, values).join('|') + ')$', 'u');
    return answer => pattern.test(StudyAnswers.japaneseKey(answer));
  }

  function wordMarker(item, direction) {
    const japanese = direction === 'en2jp';
    const prompt = japanese ? 'en' : 'jp';
    const prompts = item.forms[prompt];
    const peers = state.items.vocab.filter(peer => [...peer.forms[prompt]].some(form => prompts.has(form)));
    if (!japanese) {
      const accepted = new Set(peers.flatMap(peer => [...StudyAnswers.groupedForms(peer.en, StudyAnswers.englishKey)]));
      return answer => accepted.has(StudyAnswers.englishKey(answer));
    }
    const options = peers.flatMap(peer => itemJapaneseForms(peer).map(form => StudyAnswers.japaneseWord(form, {
      readingIndex: state.readings,
      adjective: ['adj_i', 'adj_na'].includes(peer.type),
      colour: ['colour_noun', 'colour_adj'].includes(peer.type)
    })));
    const pattern = new RegExp('^(?:' + options.join('|') + ')$', 'u');
    return answer => pattern.test(StudyAnswers.japaneseKey(answer));
  }

  function startSession(overrides) {
    const config = { ...state.setup, ...overrides };
    const deck = effectiveDeck(config);
    let cards;
    if (deck === 'sentences') {
      const frames = framePool(config.group, config.mode === 'exam');
      const count = config.count === 'all' ? frames.length : Math.min(Number(config.count), frames.length);
      cards = shuffle(frames).map((frame, index) => {
        const direction = config.direction === 'mixed' ? (index % 2 ? 'jp2en' : 'en2jp') : config.direction;
        return buildSentenceCard(frame, config.mode === 'exam' ? direction : null);
      }).filter(Boolean).slice(0, count);
    } else {
      const pool = config.items || queuedItems(config);
      const chosen = config.count === 'all' ? pool : pool.slice(0, Number(config.count));
      const direction = config.mode === 'listen' ? 'jp2en' : config.direction;
      cards = chosen.map(item => {
        if (item.deck === 'kanji') return kanjiCard(item);
        if (item.deck === 'structures') return structureCard(item);
        const card = vocabCard(item, direction);
        if (config.mode === 'typed') card.mark = wordMarker(item, card.direction);
        else if (config.mode !== 'flash') vocabularyChoices(card, item);
        return card;
      });
    }
    if (!cards.length) {
      toast('No cards match these settings.');
      return;
    }
    openSession(cards, deck, config);
  }

  function openSession(cards, deck, config) {
    state.session = { cards, deck, config, mode: config.mode, index: 0, feedback: null, revealed: false, results: [], finished: false };
    if (currentRoute() === 'study') {
      render();
      focusCard();
    } else location.hash = '#study';
    window.scrollTo({ top: 0 });
  }

  function submitAnswer(correct, given) {
    const session = state.session;
    if (!session || session.finished || session.feedback) return;
    const card = session.cards[session.index];
    session.results.push({ card, correct, given });
    recordAnswer(card.itemId, correct);
    if (session.mode === 'flash') {
      advanceSession();
    } else {
      session.feedback = { correct, given };
      render();
      $('#answer-feedback')?.focus();
    }
  }

  function advanceSession() {
    const session = state.session;
    if (!session || session.finished) return;
    if (session.index + 1 === session.cards.length) {
      session.finished = true;
    } else {
      session.index++;
      session.feedback = null;
      session.revealed = false;
    }
    render();
    focusCard();
    window.scrollTo({ top: 0 });
  }

  function focusCard() {
    const field = $('#typed-answer');
    if (field && matchMedia('(pointer: fine)').matches) field.focus({ preventScroll: true });
    else $('h1', $('#main'))?.focus({ preventScroll: true });
  }

  function currentRoute() {
    const route = location.hash.slice(1);
    return ROUTES.includes(route) ? route : 'home';
  }

  function heading(title, subtitle) {
    return '<div class="page-heading"><h1 tabindex="-1">' + esc(title) + '</h1><p>' + esc(subtitle) + '</p></div>';
  }

  function button(label, action, options = {}) {
    const classes = ['btn', options.primary ? 'btn-primary' : '', options.mini ? 'btn-mini' : '', options.quiet ? 'btn-quiet' : ''].join(' ');
    return '<button type="button" class="' + classes + '" data-action="' + action + '"' +
      (options.data != null ? ' data-value="' + esc(options.data) + '"' : '') +
      (options.disabled ? ' disabled' : '') + '>' + (options.icon ? icon(options.icon) : '') + esc(label) + '</button>';
  }

  function iconBlock(name, colour = '') {
    return '<span class="icon-block ' + colour + '">' + icon(name) + '</span>';
  }

  function metric(value, label, name, colour) {
    return '<div class="metric">' + iconBlock(name, colour) + '<div><strong>' + esc(value) + '</strong><span>' + esc(label) + '</span></div></div>';
  }

  function deckCards() {
    return Object.entries(deckInfo).map(([deck, info]) => {
      const stats = deckStats(deck);
      return '<a href="#' + info.route + '" class="deck"><div class="deck-top">' +
        iconBlock(info.icon, info.colour) + '<span class="deck-symbol" lang="ja" aria-hidden="true">' + info.symbol +
        '</span></div><div><h3>' + DECK_NAMES[deck] + '</h3><p>' + info.description + '</p></div>' +
        meter(stats.seen, stats.total, DECK_NAMES[deck] + ' cards studied') + '<small>' + stats.seen + ' of ' + stats.total + ' studied</small></a>';
    }).join('');
  }

  function week() {
    const date = new Date();
    let days = '';
    for (let offset = 6; offset >= 0; offset--) {
      const day = new Date(date);
      day.setDate(day.getDate() - offset);
      const count = state.activity[dateKey(day)] || 0;
      const label = day.toLocaleDateString('en', { weekday: 'short' });
      days += '<div class="day"' + (offset === 0 ? ' aria-current="date"' : '') + '><span class="' +
        (count ? 'active' : '') + '">' + count + '</span>' + label + '</div>';
    }
    return '<div class="week" aria-label="Answers over the last seven days">' + days + '</div>';
  }

  function homeView() {
    const stats = deckStats('mixed');
    const caughtUp = !stats.due && stats.seen === stats.total;
    const reviewStatus = stats.due ? stats.due + (stats.due === 1 ? ' card due' : ' cards due') :
      caughtUp ? 'You’re caught up' : 'Up to 10 new cards';
    const rows = [
      ['Daily review', reviewStatus, 'clock', 'orange', button('Start review', 'quick', { mini: true, disabled: caughtUp })],
      ['Exam translation', 'Translate complete sentences in either direction', 'pen', 'green',
        button('Set up exam', 'exam-setup', { mini: true, primary: true })],
      ['Typed vocabulary', 'Recall words and phrases from memory', 'book', 'blue', button('Set up recall', 'typed-setup', { mini: true })]
    ];
    return heading('Study overview', 'Year 8 Japanese') +
      '<section class="dashboard-section"><div class="section-heading"><h2>Practice tasks</h2>' +
      '<a class="text-link" href="#study">All practice modes</a></div><div class="panel task-list">' +
      rows.map(([title, subtitle, symbol, colour, action]) => '<div class="task-row">' + iconBlock(symbol, colour) +
        '<div><h3>' + title + '</h3><p>' + subtitle + '</p></div>' + action + '</div>').join('') + '</div></section>' +
      '<section class="dashboard-section"><div class="section-heading"><h2>Study library</h2><a class="text-link" href="#saved">Saved cards</a></div>' +
      '<div class="decks">' + deckCards() + '</div></section><section class="dashboard-section panel activity-box">' +
      '<div class="section-heading"><div><h2>Study activity</h2><p>Answers in the last 7 days</p></div>' +
      '<a href="#progress" class="text-link">View progress</a></div>' + week() + '</section>';
  }

  function picklist(id, label, options, value) {
    return '<label class="field" for="' + id + '"><span>' + label + '</span><span class="select-wrap"><select id="' + id + '">' +
      Object.entries(options).map(([key, name]) => '<option value="' + esc(key) + '"' + (key === String(value) ? ' selected' : '') +
        '>' + esc(name) + '</option>').join('') + '</select>' + icon('down') + '</span></label>';
  }

  function topicOptions(deck) {
    if (deck === 'vocab') {
      return { all: 'All topics', ...Object.fromEntries(Object.entries(vocabTopics).map(([key, [label]]) => [key, label])) };
    }
    const categories = [...new Set(state.items.structures.map(item => item.entry.category))].sort();
    return { all: 'All topics', ...Object.fromEntries(categories.map(name => [name, name])) };
  }

  function studyView() {
    const setup = state.setup;
    const deck = effectiveDeck(setup);
    const sentence = deck === 'sentences';
    const available = sentence ? framePool(setup.group, setup.mode === 'exam').length : queuedItems(setup).length;
    const length = setup.count === 'all' ? available : Math.min(Number(setup.count), available);
    const audioAvailable = 'speechSynthesis' in window;
    return heading('Practice', 'Choose what to study and how you want to recall it.') +
      '<div class="practice-layout"><div class="panel setup-panel"><fieldset><legend>Practice mode</legend><div class="mode-grid">' +
      Object.entries(modes).map(([mode, [title, description, name]]) => '<button type="button" class="mode" data-action="mode" data-value="' + mode +
        '" aria-pressed="' + (setup.mode === mode) + '">' + iconBlock(name) + '<span><strong>' + title +
        '</strong><small>' + description + '</small></span></button>').join('') +
      '</div></fieldset><fieldset><legend>Session settings</legend><div class="settings-grid">' +
      picklist('setup-deck', 'Deck', setup.mode === 'exam' ? { sentences: 'Sentences' } : usesVocabulary(setup.mode) ? { vocab: 'Vocabulary' } : DECK_NAMES, deck) +
      (sentence ? picklist('setup-group', 'Sentence topic', { all: 'All sentence topics', ...Object.fromEntries(
        Object.entries(META).map(([key, meta]) => [key, meta.name])) }, setup.group) :
        picklist('setup-scope', 'Cards to include', scopes, setup.scope)) +
      picklist('setup-count', 'Session length', { '5': '5 cards', '10': '10 cards', '20': '20 cards', all: 'All matching cards' }, setup.count) +
      (['vocab', 'structures'].includes(deck) ? picklist('setup-topic', 'Topic', topicOptions(deck), setup.topic) : '') +
      ((setup.mode === 'exam' || ['vocab', 'mixed'].includes(deck)) && setup.mode !== 'listen' ? picklist('setup-direction',
        setup.mode === 'exam' ? 'Translation direction' : 'Vocabulary direction',
        { mixed: 'Both directions', jp2en: 'Japanese to English', en2jp: 'English to Japanese' }, setup.direction) : '') +
      '</div></fieldset></div><aside class="panel session-summary"><h2>Your session</h2><p><strong>' + length + '</strong> ' +
      (sentence ? 'sentence prompts' : length === 1 ? 'card' : 'cards') + '</p><p>' + esc(modes[setup.mode][0]) + ' · ' + esc(DECK_NAMES[deck]) + '</p>' +
      (['typed', 'exam'].includes(setup.mode) && setup.direction !== 'jp2en' ? '<p>Japanese input tools are available during the session.</p>' : '') +
      (setup.mode === 'listen' && !audioAvailable ? '<p>Audio is unavailable in this browser. You can reveal the Japanese prompt during practice.</p>' : '') +
      (length ? '' : '<p>Choose a different card filter or topic to start.</p>') +
      button('Start practice', 'start', { primary: true, icon: 'play', disabled: !length }) + '</aside></div>';
  }
  function bookmark(id) {
    if (!id) return '';
    const saved = isSaved(id);
    return '<button type="button" class="icon-btn bookmark" data-action="bookmark" data-value="' + esc(id) +
      '" aria-label="' + (saved ? 'Remove saved card' : 'Save card') + '" aria-pressed="' + saved +
      '" title="' + (saved ? 'Remove saved card' : 'Save card') + '">' + icon('saved') + '</button>';
  }

  function cardStatus(item) {
    const progress = state.progress[item.id];
    if (!progress) return ['New', ''];
    if (isDue(item)) return ['Due', 'orange'];
    if (isTricky(item)) return ['Tricky', 'red'];
    return progress.b >= 4 ? ['Retained', 'green'] : ['Learning', 'purple'];
  }

  function statusPill(item) {
    const [label, colour] = cardStatus(item);
    return '<span class="status-pill ' + colour + '">' + label + '</span>';
  }

  function browseSettings(route) {
    return state.browse[route] ||= { query: '', topic: 'all', status: 'all', limit: 30 };
  }

  function browseItems(route) {
    const deck = route === 'grammar' ? 'structures' : route;
    const settings = browseSettings(route);
    const query = settings.query.trim().normalize('NFKC').toLocaleLowerCase();
    const items = route === 'saved' ? allItems('mixed').filter(item => isSaved(item.id)) : allItems(deck);
    return items.filter(item => {
      if (!inTopic(item, settings.topic)) return false;
      if (settings.status === 'due' && !isDue(item)) return false;
      if (settings.status === 'new' && state.progress[item.id]) return false;
      if (settings.status === 'tricky' && !isTricky(item)) return false;
      if (!query) return true;
      const entry = item.entry;
      let values;
      if (item.deck === 'vocab') values = [item.en, item.jp];
      else if (item.deck === 'kanji') values = [item.kanji, ...item.meanings, ...item.on, ...item.kun, entry.notes,
        ...item.readings.flatMap(reading => [reading.written_form, reading.word_reading_kana, reading.meaning_or_context])];
      else values = [entry.name, entry.pattern, entry.english_template, entry.formation, entry.category,
        entry.example?.japanese, entry.example?.english, ...entry.variants.flatMap(variant => [
          variant.pattern, variant.english_template, variant.example?.japanese, variant.example?.english
        ])];
      return values.some(value => String(value ?? '').normalize('NFKC').toLocaleLowerCase().includes(query));
    });
  }

  function renderVocab(item) {
    return '<article class="reference-row vocab-row"><div><h3>' + esc(item.en) + '</h3>' + statusPill(item) +
      '</div><div class="word" lang="ja">' + esc(item.jp) + '</div><div class="row-actions">' +
      speakBtn(item.jp, 'Listen to ' + item.en) + bookmark(item.id) + '</div></article>';
  }

  function renderKanji(item) {
    const entry = item.entry;
    const readings = item.readings.map(reading => '<li><strong lang="ja">' + esc(reading.written_form) + '</strong> ' +
      '<span lang="ja">' + esc(reading.word_reading_kana) + '</span>' +
      (reading.meaning_or_context ? '<small>' + esc(reading.meaning_or_context) + '</small>' : '') + '</li>').join('');
    return '<article class="reference-row"><div class="reference-head"><div class="kanji-tile" lang="ja">' + esc(item.kanji) + '</div>' +
      '<div><h3>' + esc(item.meanings.join(' / ')) + '</h3><div class="reference-meta">' + statusPill(item) +
      (entry.mandatory_in_vault ? '<span>Required</span>' : '') + '</div></div><div class="row-actions">' +
      speakBtn(item.on[0] || item.kun[0], 'Listen to a reading') + bookmark(item.id) + '</div></div>' +
      '<details class="reference-details"><summary>Readings and examples</summary><dl class="readings">' +
      '<dt>On-yomi</dt><dd lang="ja">' + esc(item.on.join('・') || '—') + '</dd><dt>Kun-yomi</dt><dd lang="ja">' +
      esc(item.kun.join('・') || '—') + '</dd></dl>' + (readings ? '<ul class="example-list">' + readings + '</ul>' : '') +
      (entry.notes ? '<p>' + esc(entry.notes) + '</p>' : '') + sourcesHtml(entry.sources) + '</details></article>';
  }

  function exampleBlock(example) {
    if (!example?.japanese) return '';
    return '<div class="example"><div><p lang="ja">' + esc(example.japanese) + '</p><p>' + esc(example.english) +
      '</p></div>' + speakBtn(example.japanese, 'Listen to example') + '</div>';
  }

  function renderGrammar(item) {
    const entry = item.entry;
    const variants = (entry.variants || []).map(variant => '<div class="variant"><p lang="ja">' + esc(variant.pattern) +
      '</p><p>' + esc(variant.english_template) + '</p>' + exampleBlock(variant.example) + '</div>').join('');
    return '<article class="pattern"><div class="reference-head"><div><p class="category">' + esc(entry.category) +
      '</p><h3>' + esc(entry.name) + '</h3></div><div class="row-actions">' + statusPill(item) + bookmark(item.id) +
      '</div></div><div class="pattern-jp" lang="ja">' + esc(entry.pattern) + '</div><p>' + esc(entry.english_template) +
      '</p>' + exampleBlock(entry.example) + '<details class="reference-details"><summary>How it works' +
      (variants ? ' and variations' : '') + '</summary><p>' + esc(entry.formation) + '</p>' + variants +
      (entry.notes ? '<p>' + esc(entry.notes) + '</p>' : '') + sourcesHtml(entry.sources) + '</details></article>';
  }

  function browseResults(route) {
    const settings = browseSettings(route);
    const items = browseItems(route);
    const end = Math.min(settings.limit, items.length);
    const renderers = { vocab: renderVocab, kanji: renderKanji, structures: renderGrammar };
    const empty = route === 'saved' && !state.settings.saved.length ? 'Use the bookmark button on a card to save it here.' :
      'No cards match your search and filters.';
    return '<div class="results-toolbar"><p role="status">' + (end < items.length ? 'Showing ' + end + ' of ' : '') +
      items.length + (items.length === 1 ? ' card' : ' cards') + '</p>' +
      button('Practise these cards', 'practice-list', { mini: true, icon: 'practice', disabled: !items.length }) + '</div>' +
      (items.length ? '<div class="reference-list">' + items.slice(0, end).map(item => renderers[item.deck](item)).join('') +
      '</div>' : '<p class="panel empty">' + empty + '</p>') + (end < items.length ?
      '<div class="more">' + button('Show 30 more', 'more') + '</div>' : '');
  }

  function libraryView(route) {
    const settings = browseSettings(route);
    const titles = { vocab: 'Vocabulary', kanji: 'Kanji', grammar: 'Grammar', saved: 'Saved cards' };
    const subtitles = {
      vocab: 'Search words and phrases, listen to pronunciations, or study by topic.',
      kanji: 'Look up characters, readings and examples from the course.',
      grammar: 'Explore sentence patterns and see how to use them.',
      saved: 'Review the cards you bookmarked for extra practice.'
    };
    return heading(titles[route], subtitles[route]) + '<div class="panel filters"><label class="field" for="library-search"><span>Search</span>' +
      '<span class="search-wrap">' + icon('search') + '<input type="search" id="library-search" value="' + esc(settings.query) +
      '" placeholder="' + (route === 'vocab' ? 'English or Japanese' : 'Search cards') + '" autocomplete="off"></span></label>' +
      (route === 'vocab' || route === 'grammar' ? picklist('browse-topic', 'Topic', topicOptions(route === 'grammar' ? 'structures' : route), settings.topic) : '') +
      picklist('browse-status', 'Status', { all: 'Any status', due: 'Due', new: 'New', tricky: 'Tricky' }, settings.status) +
      '</div><div id="browse-results">' + browseResults(route) + '</div>';
  }

  function progressView() {
    const stats = deckStats('mixed');
    const attempts = stats.correct + stats.missed;
    return heading('Progress', 'See what you’ve studied and build a regular review habit.') +
      '<div class="metrics">' + metric(attempts ? percent(stats.correct, attempts) + '%' : '—', 'Card accuracy', 'target', '') +
      metric(stats.retained, 'Cards retained', 'check', 'green') + metric(streakCount(), 'Day streak', 'flame', 'orange') + '</div>' +
      '<section class="dashboard-section panel activity-box"><h2>Study activity</h2><p class="muted">Answers in the last 7 days</p>' + week() +
      '<div class="goal-settings">' + picklist('goal-setting', 'Daily answer goal', { 5: '5 answers', 10: '10 answers', 15: '15 answers', 20: '20 answers' }, state.settings.goal) +
      '<p>' + todayCount() + ' answered today</p></div></section><section class="dashboard-section">' +
      '<div class="section-heading"><h2>Deck coverage</h2></div><div class="decks">' + deckCards() +
      '</div></section><section class="dashboard-section panel activity-box"><h2>Progress storage</h2>' +
      '<p class="muted">' + (storageOK ? 'Progress and bookmarks are saved in this browser.' : 'This browser could not save your progress.') +
      '</p><div class="actions storage-actions">' + button('Reset study progress', 'reset', { mini: true, quiet: true }) + '</div></section>';
  }

  function showText(value) {
    return '<span' + (hasJa(value) ? ' lang="ja"' : '') + '>' + esc(value) + '</span>';
  }

  const kanaGroups = [
    'あいうえお かきくけこ さしすせそ たちつてと なにぬねの はひふへほ まみむめも やゆよ らりるれろ わをん',
    'がぎぐげご ざじずぜぞ だぢづでど ばびぶべぼ ぱぴぷぺぽ ゔ',
    'ぁぃぅぇぉ ゃゅょ っ ゎ ー ・ 、 。'
  ];

  function japaneseTools() {
    return '<details class="japanese-tools"><summary>Japanese input tools</summary><div class="input-tools-body">' +
      '<div class="input-tabs" aria-label="Writing system">' +
      ['Hiragana', 'Katakana', 'Kanji'].map((label, index) => '<button type="button" data-action="input-script" data-value="' +
        index + '" aria-pressed="' + (index === 0) + '">' + label + '</button>').join('') +
      '</div><div id="input-script-panel">' + scriptPanel(0) + '</div></div></details>';
  }

  function characterButton(character, label, replace = false) {
    return '<button type="button" class="character-key" data-action="' + (replace ? 'replace-reading' : 'insert-character') +
      '" data-value="' + esc(character) + '"' + (label ? ' title="' + esc(label) + '" aria-label="' + esc(character + ' ' + label) + '"' : '') +
      '><span lang="ja">' + esc(character) + '</span></button>';
  }

  function scriptPanel(script) {
    if (script === 2) {
      return '<label class="field" for="kanji-lookup"><span>Find kanji by reading, meaning, or character</span>' +
        '<input id="kanji-lookup" type="search" autocomplete="off" placeholder="e.g. がく or school"></label>' +
        '<div class="actions input-edit">' + button('Use selected reading', 'lookup-selection', { mini: true, quiet: true }) +
        '<span id="selected-reading"></span></div><div id="kanji-results">' + kanjiResults('') + '</div>';
    }
    return kanaGroups.map((group, index) => '<div class="kana-group" aria-label="' +
      ['Basic kana', 'Voiced kana', 'Small kana and punctuation'][index] + '">' +
      Array.from(script === 1 ? StudyAnswers.katakana(group.replace(/ /g, '')) : group.replace(/ /g, ''),
        character => characterButton(character)).join('') + '</div>').join('') +
      '<div class="actions input-edit">' + button('Space', 'insert-character', { mini: true, quiet: true, data: ' ' }) +
      button('Backspace', 'delete-character', { mini: true, quiet: true }) + '</div>';
  }

  function kanjiResults(query, replacement) {
    const term = StudyAnswers.kana(query.trim()).toLowerCase();
    const entries = new Map();
    for (const item of state.items.kanji) {
      entries.set(item.kanji, { character: item.kanji, readings: item.on.concat(item.kun), meaning: item.meanings.join(' / ') });
    }
    if (term) {
      for (const examples of state.readings.values()) {
        for (const example of examples) {
          if (entries.has(example.written)) continue;
          entries.set(example.written, { character: example.written, readings: [example.reading], meaning: example.meaning || '' });
        }
      }
      for (const [reading, written] of Object.entries(StudyAnswers.kanjiSpellings)) {
        for (const character of written) {
          if (!entries.has(character) && /\p{Script=Han}/u.test(character)) {
            entries.set(character, { character, readings: [reading], meaning: '' });
          }
        }
      }
    }
    const matches = [...entries.values()].filter(({ character, readings, meaning }) =>
      !term || [character, ...readings, meaning].some(value => StudyAnswers.kana(value).toLowerCase().includes(term)));
    if (term) matches.sort((a, b) => Number(b.readings.some(reading => StudyAnswers.kana(reading) === term)) -
      Number(a.readings.some(reading => StudyAnswers.kana(reading) === term)));
    const shown = term ? matches.slice(0, 40) : matches;
    return shown.length ? '<div class="kana-group kanji-keys">' + shown.map(({ character, readings, meaning }) =>
      characterButton(character, [...readings, meaning].filter(Boolean).join(' · '), replacement)).join('') +
      '</div>' + (shown.length < matches.length ? '<p class="muted">Refine the search to see more matches.</p>' : '') :
      '<p class="muted">No matching kanji in the study library.</p>';
  }

  function updateKanjiResults(query) {
    const answer = $('#typed-answer');
    const selected = answer.value.slice(answer.selectionStart, answer.selectionEnd);
    const replace = Boolean(selected && StudyAnswers.japaneseKey(selected) === StudyAnswers.japaneseKey(query));
    $('#selected-reading').textContent = replace ? 'Replacing ' + selected : '';
    $('#kanji-results').innerHTML = kanjiResults(query, replace);
  }

  function editJapanese(text, removePrevious = false, replaceReading = false) {
    const answer = $('#typed-answer');
    const start = answer.selectionStart;
    const end = answer.selectionEnd;
    const deleteStart = removePrevious && start === end && start ? start - Array.from(answer.value.slice(0, start)).at(-1).length : start;
    const replace = replaceReading && start !== end &&
      StudyAnswers.japaneseKey(answer.value.slice(start, end)) === StudyAnswers.japaneseKey($('#kanji-lookup').value);
    const replaceEnd = replaceReading && !replace ? start : end;
    if (answer.value.length - (replaceEnd - deleteStart) + text.length > answer.maxLength) return;
    answer.setRangeText(text, deleteStart, replaceEnd, 'end');
    answer.focus({ preventScroll: true });
  }

  function sessionView(session) {
    if (session.finished) return resultsView(session);
    const card = session.cards[session.index];
    const count = session.cards.length;
    const title = session.config.label || (session.mode === 'exam' ? modes.exam[0] : DECK_NAMES[session.deck]);
    const progress = session.results.length;
    const flash = session.mode === 'flash';
    const listening = session.mode === 'listen';
    const typed = ['typed', 'exam'].includes(session.mode);
    const feedback = session.feedback;
    const canHear = 'speechSynthesis' in window;
    const prompt = card.kind === 'sentence' ? card.prompt : esc(card.prompt);
    const showPrompt = !listening || session.revealed || feedback;
    let actions;
    if (flash) {
      actions = !session.revealed ? button('Reveal answer', 'reveal', { primary: true }) :
        button('Again', 'grade', { data: 'again' }) + button('Got it', 'grade', { primary: true, data: 'correct' });
    } else if (typed) {
      actions = feedback ? '' : '<form id="typed-form"><label class="field" for="typed-answer"><span>' +
        (card.direction === 'en2jp' ? 'Your answer in Japanese' : 'Your answer in English') +
        '</span><textarea id="typed-answer" name="answer" rows="' + (card.kind === 'translation' ? 3 : 1) +
        '" required maxlength="400" autocomplete="off" autocapitalize="off" spellcheck="false"' +
        (card.direction === 'en2jp' ? ' lang="ja"' : '') + '></textarea></label>' +
        (card.direction === 'en2jp' ? japaneseTools() : '') +
        '<div class="actions"><button class="btn btn-primary" type="submit">Check answer</button>' +
        button('Show answer', 'skip-answer', { quiet: true }) + '</div></form>';
    } else {
      actions = '<div class="options" aria-label="Answer choices">' + card.options.map((option, index) => {
        const correct = feedback && index === card.correctIndex;
        const wrong = feedback && feedback.given === option && !correct;
        const style = correct ? ' correct' : wrong ? ' wrong' : '';
        return '<button type="button" class="option' + style + '" data-action="answer" data-value="' + index + '"' +
          (feedback ? ' disabled' : '') + '><kbd>' + (index + 1) + '</kbd>' + showText(option) +
          (correct ? icon('check') : wrong ? icon('close') : '') + '</button>';
      }).join('') + '</div>';
    }
    const helper = flash ? session.revealed ? '1 Again · 2 Got it' : 'Space to reveal' :
      feedback ? 'Enter to continue' : typed ? '' : 'Number keys 1–' + card.options.length + ' to choose';
    return '<div class="session"><div class="section-heading session-top"><div><h1 tabindex="-1">' + esc(title) +
      '</h1><p>' + esc(modes[session.mode][0]) + (session.mode === 'exam' ? ' · Question ' : ' · Card ') + (session.index + 1) + ' of ' + count + '</p></div>' +
      button('End session', 'end', { mini: true, quiet: true }) + '</div>' + meter(progress, count, 'Session completion') +
      '<article class="panel study-card"><div class="card-top"><span class="label">' +
      esc(listening ? 'Listen for the meaning' : card.label) + '</span><div class="row-actions">' +
      ((!listening && card.promptJa && card.kind === 'vocab') ? speakBtn(card.speech, 'Listen to prompt') : '') +
      bookmark(card.itemId) + '</div></div><div class="prompt-wrap">' +
      (listening ? '<div class="actions listening-controls">' + (canHear ? speakBtn(card.speech, 'Play Japanese audio') : '') +
      (showPrompt ? '' : button('Show Japanese', 'reveal', { mini: true, quiet: true })) + '</div>' : '') +
      (showPrompt ? '<div class="prompt ' + esc(card.promptClass) + '"' + (card.promptJa ? ' lang="ja"' : '') + '>' +
      prompt + '</div>' : '<div class="prompt listening-title">What did you hear?</div>') +
      (card.clue ? '<p class="muted">' + esc(card.clue) + '</p>' : '') + '</div>' +
      (flash && session.revealed ? '<div id="answer-feedback" class="feedback" tabindex="-1"><div>' + card.detailHtml +
      '</div>' + speakBtn(card.speech, 'Listen to answer') + '</div>' : '') +
      (flash ? '<div class="actions card-actions">' + actions + '</div>' : actions) +
      (feedback ? '<div id="answer-feedback" class="feedback ' + (feedback.correct ? 'correct' : 'wrong') +
        '" tabindex="-1"><div><h2>' + (feedback.correct ? 'Correct' : 'Review this one') + '</h2>' +
        (typed && feedback.given ? '<p>Your answer: ' + showText(feedback.given) + '</p>' : '') +
        (card.kind === 'kanji' ? '<p>Answer: ' + showText(card.answer) + '</p>' : '') +
        '<div>' + card.detailHtml + '</div></div>' + speakBtn(card.speech, 'Listen to answer') + '</div>' +
        '<div class="actions card-actions">' + button(session.index + 1 === count ? 'See results' : 'Next card', 'next', { primary: true }) +
        '</div>' : '') + (helper ? '<p class="key-help">' + helper + '</p>' : '') + '</article></div>';
  }

  function resultsView(session) {
    const missed = session.results.filter(result => !result.correct);
    const correct = session.results.length - missed.length;
    return '<div class="session">' + heading('Session results', session.config.label || (session.mode === 'exam' ? modes.exam[0] : DECK_NAMES[session.deck])) +
      '<div class="metrics">' + metric(session.results.length, 'Answered', 'cards', '') + metric(correct, 'Correct', 'check', 'green') +
      metric(percent(correct, session.results.length) + '%', 'Accuracy', 'target', 'blue') + '</div>' +
      '<div class="panel results-panel"><div class="actions">' +
      (missed.length ? button('Retry ' + missed.length + (missed.length === 1 ? ' missed card' : ' missed cards'), 'retry-missed', { primary: true }) : '') +
      '<a href="#home" class="btn' + (missed.length ? '' : ' btn-primary') + '">Back to overview</a>' +
      button('New session', 'end', { quiet: true }) + '</div></div>' +
      (missed.length ? '<section class="dashboard-section"><div class="section-heading"><h2>Cards to review</h2></div><div class="reference-list">' +
        missed.map(({ card }) => '<article class="reference-row missed-row"><div><small>' + esc(card.label) + '</small><div>' +
          card.detailHtml + '</div></div><div class="row-actions">' + speakBtn(card.speech) + bookmark(card.itemId) + '</div></article>').join('') +
        '</div></section>' : '') + '</div>';
  }

  function renderNavigation(route) {
    const current = navGroups.flatMap(group => group.links).find(([key]) => key === route);
    $('#navigation').innerHTML = navGroups.map(group => '<div class="nav-group"><p class="nav-label">' + group.label +
      '</p>' + group.links.map(([key, label, symbol]) => '<a href="#' + key + '" class="nav-link"' +
        (key === route ? ' aria-current="page"' : '') + '>' + icon(symbol) + '<span>' + label + '</span></a>').join('') + '</div>').join('');
    $('#breadcrumb').innerHTML = '<div class="crumb"><span>' + current[1] + '</span></div>';
    const group = navGroups.find(section => section.links.some(([key]) => key === route));
    $('#view-tabs').innerHTML = group.links.map(([key, label]) => '<a href="#' + key + '"' +
      (key === route ? ' aria-current="page"' : '') + '>' + label + '</a>').join('');
    document.title = current[1] + ' · Year 8 Japanese';
  }

  function renderStatus() {
    const streak = streakCount();
    const today = todayCount();
    const goal = state.settings.goal;
    $('#top-status').innerHTML = '<span class="streak">' + icon('flame') + streak + ' day streak</span>';
    $('#daily-goal').innerHTML = '<div class="goal"><span class="goal-title">' + icon('target') + ' Daily goal</span>' +
      meter(today, goal, 'Daily answer goal') + '<p>' + today + ' / ' + goal + ' answers</p></div>';
  }

  function render() {
    const route = currentRoute();
    if (state.route !== route) {
      renderNavigation(route);
      state.route = route;
    }
    renderStatus();
    if (state.error) {
      $('#main').innerHTML = heading('Couldn’t load the study decks', location.protocol === 'file:' ?
        'Open this app through a local web server or GitHub Pages.' : 'Check your connection and try loading the decks again.') +
        button('Try again', 'reload');
      return;
    }
    if (!state.loaded) {
      $('#main').innerHTML = '<p class="loading" role="status">Loading your study decks…</p>';
      return;
    }
    const view = route === 'home' ? homeView() : route === 'progress' ? progressView() :
      route === 'study' ? (state.session ? sessionView(state.session) : studyView()) : libraryView(route);
    $('#main').innerHTML = view;
  }

  function applyTheme() {
    const theme = state.settings.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    document.documentElement.dataset.theme = theme;
    $('meta[name="theme-color"]').content = theme === 'dark' ? '#152421' : '#edf3f1';
    $('#theme-toggle').innerHTML = theme === 'dark' ? icon('sun') + '<span>Light mode</span>' : icon('moon') + '<span>Dark mode</span>';
  }

  function speak(text) {
    const clean = String(text || '').split(' / ')[0].replace(/[（(][^）)]*[）)]/g, '').trim();
    if (!clean) return;
    if (!('speechSynthesis' in window)) {
      toast('Japanese audio is unavailable in this browser.');
      return;
    }
    window.speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(clean);
    speech.lang = 'ja-JP';
    speech.rate = 0.84;
    const japaneseVoice = window.speechSynthesis.getVoices().find(voice => /^ja/i.test(voice.lang));
    if (japaneseVoice) speech.voice = japaneseVoice;
    speech.onerror = event => {
      if (!['interrupted', 'canceled'].includes(event.error)) toast('Japanese audio could not play. Check your device’s voice settings.');
    };
    window.speechSynthesis.speak(speech);
  }

  function toast(message) {
    const host = $('#toasts');
    const notice = document.createElement('p');
    notice.className = 'toast';
    notice.textContent = message;
    host.replaceChildren(notice);
    setTimeout(() => notice.remove(), 3300);
  }

  function updateBrowse() {
    $('#browse-results').innerHTML = browseResults(currentRoute());
  }

  function toggleBookmark(control) {
    const id = control.dataset.value;
    const saved = isSaved(id);
    state.settings.saved = saved ? state.settings.saved.filter(value => value !== id) : [...state.settings.saved, id];
    saveStore();
    if (currentRoute() === 'saved') {
      updateBrowse();
      $('#library-search').focus({ preventScroll: true });
    } else {
      control.setAttribute('aria-pressed', String(!saved));
      control.setAttribute('aria-label', saved ? 'Save card' : 'Remove saved card');
      control.title = control.getAttribute('aria-label');
    }
    toast(saved ? 'Removed from saved cards' : 'Card saved');
  }

  function chooseOption(index) {
    const session = state.session;
    if (!session || session.finished || session.feedback || !['quiz', 'listen'].includes(session.mode)) return;
    const card = session.cards[session.index];
    if (index < 0 || index >= card.options.length) return;
    submitAnswer(index === card.correctIndex, card.options[index]);
  }

  function reveal() {
    const session = state.session;
    session.revealed = true;
    render();
    if (session.mode === 'flash') $('#answer-feedback')?.focus();
    else $('.option')?.focus({ preventScroll: true });
  }

  function endSession() {
    state.session = null;
    render();
    focusCard();
    window.scrollTo({ top: 0 });
  }

  function bindEvents() {
    document.addEventListener('click', event => {
      const control = event.target.closest('[data-action]');
      if (!control || control.disabled) return;
      const { action, value, speak: phrase } = control.dataset;
      const session = state.session;
      switch (action) {
        case 'skip': event.preventDefault(); $('#main').focus(); break;
        case 'theme':
          state.settings.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
          applyTheme();
          saveStore();
          break;
        case 'speak': speak(phrase); break;
        case 'bookmark': toggleBookmark(control); break;
        case 'quick': {
          const scope = deckStats('mixed').due ? 'due' : 'smart';
          startSession({ deck: 'mixed', scope, count: '10', mode: 'flash', topic: 'all', direction: 'mixed', label: 'Daily review' });
          break;
        }
        case 'mode': {
          const previousDeck = effectiveDeck(state.setup);
          state.setup.mode = value;
          if (effectiveDeck(state.setup) !== previousDeck) state.setup.topic = 'all';
          render();
          $('[data-action="mode"][aria-pressed="true"]').focus();
          break;
        }
        case 'start': startSession(); break;
        case 'exam-setup':
        case 'typed-setup':
          state.setup.mode = action === 'exam-setup' ? 'exam' : 'typed';
          state.setup.topic = 'all';
          location.hash = '#study';
          break;
        case 'input-script':
          $all('[data-action="input-script"]').forEach(tab => tab.setAttribute('aria-pressed', String(tab === control)));
          $('#input-script-panel').innerHTML = scriptPanel(Number(value));
          break;
        case 'insert-character': editJapanese(value); break;
        case 'replace-reading': editJapanese(value, false, true); break;
        case 'delete-character': editJapanese('', true); break;
        case 'lookup-selection': {
          const answer = $('#typed-answer');
          const reading = answer.value.slice(answer.selectionStart, answer.selectionEnd);
          $('#kanji-lookup').value = reading;
          updateKanjiResults(reading);
          $('#kanji-lookup').focus({ preventScroll: true });
          break;
        }
        case 'end':
          if (session.finished || !session.results.length || window.confirm('End this session? Your completed answers will stay saved.')) endSession();
          break;
        case 'answer': chooseOption(Number(value)); break;
        case 'reveal': reveal(); break;
        case 'grade': submitAnswer(value === 'correct'); break;
        case 'skip-answer': submitAnswer(false, $('#typed-answer').value.trim()); break;
        case 'next': advanceSession(); break;
        case 'retry-missed':
          openSession(shuffle(session.results.filter(result => !result.correct).map(result => result.card)),
            session.deck, { ...session.config, mode: ['exam', 'typed'].includes(session.mode) ? session.mode : 'flash', label: 'Missed cards' });
          break;
        case 'more': {
          const settings = browseSettings(currentRoute());
          const shown = settings.limit;
          settings.limit += 30;
          updateBrowse();
          $all('.reference-list article')[shown]?.querySelector('button')?.focus({ preventScroll: true });
          break;
        }
        case 'practice-list':
          startSession({ mode: 'flash', deck: 'mixed', items: shuffle(browseItems(currentRoute())), count: '10',
            topic: 'all', label: 'Library practice' });
          break;
        case 'reload': loadData(); render(); break;
        case 'reset':
          if (window.confirm('Reset all study progress and history?')) {
            state.progress = {};
            state.activity = {};
            saveStore();
            render();
            $('[data-action="reset"]').focus();
            toast('Study progress reset');
          }
          break;
      }
    });

    document.addEventListener('change', event => {
      const { id, value } = event.target;
      if (id.startsWith('setup-')) {
        const field = id.slice('setup-'.length);
        state.setup[field] = value;
        if (field === 'deck') state.setup.topic = 'all';
        render();
        document.getElementById(id)?.focus({ preventScroll: true });
      } else if (id.startsWith('browse-')) {
        const settings = browseSettings(currentRoute());
        settings[id.slice('browse-'.length)] = value;
        settings.limit = 30;
        updateBrowse();
      } else if (id === 'goal-setting') {
        state.settings.goal = Number(value);
        saveStore();
        render();
        $('#goal-setting').focus({ preventScroll: true });
      }
    });

    document.addEventListener('input', event => {
      if (event.target.id === 'kanji-lookup') {
        updateKanjiResults(event.target.value);
        return;
      }
      if (event.target.id !== 'library-search') return;
      const settings = browseSettings(currentRoute());
      settings.query = event.target.value;
      settings.limit = 30;
      updateBrowse();
    });

    document.addEventListener('submit', event => {
      if (event.target.id !== 'typed-form') return;
      event.preventDefault();
      const session = state.session;
      const answer = $('#typed-answer').value.trim();
      if (!answer) return;
      submitAnswer(session.cards[session.index].mark(answer), answer);
    });

    document.addEventListener('keydown', event => {
      if (event.target.id === 'kanji-lookup' && event.key === 'Enter' && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        $('#kanji-results button')?.focus();
        return;
      }
      if (event.target.id === 'typed-answer' && event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        event.target.form.requestSubmit();
        return;
      }
      const session = state.session;
      if (!session || session.finished || currentRoute() !== 'study' || event.isComposing ||
          event.altKey || event.ctrlKey || event.metaKey || event.repeat ||
          event.target.closest('input, select, textarea, button, a, summary, [contenteditable]')) return;
      if (session.feedback && event.key === 'Enter') advanceSession();
      else if (session.mode === 'flash' && !session.revealed && event.key === ' ') reveal();
      else if (session.mode === 'flash' && session.revealed && ['1', '2'].includes(event.key)) submitAnswer(event.key === '2');
      else if (['quiz', 'listen'].includes(session.mode) && !session.feedback && /^[1-4]$/.test(event.key)) chooseOption(Number(event.key) - 1);
      else return;
      event.preventDefault();
    });

    window.addEventListener('hashchange', () => {
      if (currentRoute() !== 'study') state.session = null;
      render();
      focusCard();
      window.scrollTo({ top: 0 });
    });
  }

  loadStore();
  if (!Array.isArray(state.settings.saved)) state.settings.saved = [];
  if (![5, 10, 15, 20].includes(state.settings.goal)) state.settings.goal = 10;
  applyTheme();
  bindEvents();
  render();
  loadData();
})();
