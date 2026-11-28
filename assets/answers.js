/* Mark answers against generated variants while keeping the sentence meaning intact. */
const StudyAnswers = (() => {
  'use strict';

  const contractions = {
    "i'm": 'i am', "i'll": 'i will', "i'd": 'i would', "you're": 'you are', "it's": 'it is',
    "that's": 'that is', "there's": 'there is', "they're": 'they are', "we're": 'we are',
    "don't": 'do not', "doesn't": 'does not', "didn't": 'did not', "isn't": 'is not',
    "aren't": 'are not', "wasn't": 'was not', "weren't": 'were not', "what's": 'what is'
  };
  const smallNumbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
  const tens = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
  const englishNumbers = new Map([...smallNumbers.map((word, index) => [word, index]),
    ...tens.map((word, index) => [word, (index + 2) * 10]), ['hundred', 100], ['thousand', 1000]]);
  const englishSynonyms = [
    ['big', 'large'], ['small', 'little'], ['tasty', 'delicious'], ['beautiful', 'pretty'],
    ['famous', 'well-known'], ['bright', 'cheerful'], ['fun', 'enjoyable'], ['kind', 'gentle'],
    ['busy', 'occupied'], ['shop', 'store'], ['movie', 'film'], ['saxophone', 'sax'],
    ['candy', 'sweets', 'lollies'], ['grey', 'gray'], ['color', 'colour'], ['prawn', 'shrimp'],
    ['soccer', 'football'], ['riceball', 'rice ball'], ['boxed lunch', 'bento'], ['father', 'dad'],
    ['mother', 'mum', 'mom'], ['older', 'elder'], ['pick', 'choose', 'select']
  ];
  const englishAliases = new Map(englishSynonyms.flatMap(group => group.map(word => [word, group])));
  const kanjiSpellings = {
    'わたし': ['私'], 'ぼく': ['僕'], 'きょう': ['今日'], 'きのう': ['昨日'], 'あした': ['明日'],
    'がっこう': ['学校'], 'えき': ['駅'], 'えきまえ': ['駅前'], 'こうえん': ['公園'], 'じんじゃ': ['神社'],
    'としょかん': ['図書館'], 'ともだち': ['友達'], 'うち': ['家'], 'いえ': ['家'], 'みせ': ['店'],
    'てら': ['寺', 'お寺', 'おてら'], 'しろ': ['城', 'お城', 'おしろ'], 'にわ': ['庭'], 'まち': ['町', '街'],
    'ねこ': ['猫'], 'いぬ': ['犬'], 'とり': ['鳥'], 'さかな': ['魚'], 'うさぎ': ['兎'], 'うま': ['馬'],
    'みず': ['水'], 'おちゃ': ['お茶'], 'こうちゃ': ['紅茶'], 'ぎゅうにゅう': ['牛乳'],
    'すし': ['寿司', '鮨'], 'にく': ['肉'], 'やさい': ['野菜'], 'ごはん': ['ご飯'], 'くだもの': ['果物'],
    'とうふ': ['豆腐'], 'みそしる': ['味噌汁'], 'てんぷら': ['天ぷら', '天麩羅'],
    'べんきょう': ['勉強'], 'かいもの': ['買い物'], 'しょどう': ['書道'], 'からて': ['空手'],
    'けんどう': ['剣道'], 'れんしゅう': ['練習'], 'うた': ['歌'], 'がっき': ['楽器'],
    'かぞく': ['家族'], 'せんせい': ['先生'], 'ちち': ['父'], 'はは': ['母'], 'あに': ['兄'],
    'あね': ['姉'], 'おとうと': ['弟'], 'いもうと': ['妹'], 'こども': ['子供', '子ども'],
    'にほん': ['日本', 'にっぽん'], 'ちゅうごく': ['中国'], 'かんこく': ['韓国'],
    'げつようび': ['月曜日', '月よう日'], 'かようび': ['火曜日', '火よう日'],
    'すいようび': ['水曜日', '水よう日'], 'もくようび': ['木曜日', '木よう日'],
    'きんようび': ['金曜日', '金よう日'], 'どようび': ['土曜日', '土よう日'], 'にちようび': ['日曜日', '日よう日'],
    'あか': ['赤'], 'あお': ['青'], 'あかい': ['赤い'], 'あおい': ['青い'], 'しろい': ['白い'],
    'きいろ': ['黄色'], 'きいろい': ['黄色い'], 'くろ': ['黒'], 'くろい': ['黒い'], 'しろの': ['白の', '白い'],
    'おおき': ['大き'], 'ちいさ': ['小さ'], 'おいし': ['美味し'], 'やさし': ['優し'],
    'おもしろ': ['面白'], 'たのし': ['楽し'], 'あたらし': ['新し'], 'ふる': ['古'],
    'たか': ['高'], 'いそがし': ['忙し'], 'かわい': ['可愛'], 'うつくし': ['美し'],
    'ゆうめい': ['有名'], 'しずか': ['静か'], 'べんり': ['便利'], 'きれい': ['綺麗'],
    'げんき': ['元気'], 'すき': ['好き'], 'きらい': ['嫌い'], 'だいすき': ['大好き'],
    'だいきらい': ['大嫌い'], 'ひとり': ['一人', '1人'], 'ふたり': ['二人', '2人']
  };
  const literalSpellings = {
    'わたしは': ['私は'], 'ぼくは': ['僕は'], 'かぞく': ['家族'], 'なんようび': ['何曜日', '何よう日'],
    'すき': ['好き'], 'たべ': ['食べ'], 'のみ': ['飲み'], 'うたい': ['歌い'], 'いき': ['行き'],
    'すんで': ['住んで'], 'なに': ['何'], 'おねがい': ['お願い'], 'ください': ['下さい'], 'えん': ['円'],
    'ねん': ['年'], 'ゆうめい': ['有名'], 'さい': ['歳', '才'], 'じん': ['人'],
    'ひき': ['弾き'], 'ふき': ['吹き'], 'たたき': ['叩き']
  };

  function englishKey(value) {
    const words = value.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'")
      .replace(/\b[a-z]+(?:'[a-z]+)?\b/g, word => contractions[word] || word)
      .replace(/(?<=\d),(?=\d{3}\b)/g, '').replace(/['’]/g, '')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/);
    const result = [];
    for (let index = 0; index < words.length; index++) {
      const word = words[index];
      if (englishNumbers.has(word) && !['hundred', 'thousand'].includes(word)) {
        // A single spoken number can include scale words and an optional “and”.
        let amount = englishNumbers.get(word);
        let total = 0;
        let next = words[index + 1];
        while (next === 'hundred' || next === 'thousand') {
          amount *= englishNumbers.get(next);
          if (next === 'thousand') { total += amount; amount = 0; }
          index++;
          if (words[index + 1] === 'and' && englishNumbers.has(words[index + 2])) index++;
          next = words[index + 1];
          if (!englishNumbers.has(next) || ['hundred', 'thousand'].includes(next)) break;
          amount += englishNumbers.get(next);
          index++;
          next = words[index + 1];
        }
        if (amount % 100 >= 20 && amount % 10 === 0 && englishNumbers.get(next) > 0 && englishNumbers.get(next) < 10) {
          amount += englishNumbers.get(next);
          index++;
        }
        result.push(String(total + amount));
      } else if (!['a', 'an', 'the'].includes(word)) result.push(word);
    }
    // Preserve the quantity in “a person” for the family-size exercise.
    return result.join(' ').replace(/\bthere is person\b/g, 'there is 1 person');
  }

  function kana(value) {
    return value.normalize('NFKC').replace(/[ァ-ヶゝゞ]/g, char => String.fromCharCode(char.charCodeAt(0) - 0x60));
  }

  function katakana(value) {
    return value.replace(/[ぁ-ゖゝゞ]/g, char => String.fromCharCode(char.charCodeAt(0) + 0x60));
  }

  function japaneseKey(value) {
    return kana(value).replace(/[\s\p{P}]/gu, '');
  }

  function splitForms(value) {
    return value.split(/\s*[\/／]\s*/).flatMap(part => [
      part, part.replace(/[（(][^）)]*[）)]/g, ''), part.replace(/[（）()]/g, '')
    ]).map(part => part.trim()).filter(Boolean);
  }

  function englishWords(value) {
    const words = splitForms(value.replace(/\s*\([^)]*\)\s*/g, ' '));
    return [...new Set(words.flatMap(word => englishAliases.get(word.toLowerCase()) || [word]))];
  }

  function groupedForms(value, key) {
    const forms = [value, ...splitForms(value)];
    if (key === englishKey) forms.push(...englishWords(value));
    return new Set(forms.map(key).filter(Boolean));
  }

  function escapePattern(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function alternatives(values) {
    return '(?:' + [...new Set(values)].map(value => escapePattern(japaneseKey(value))).join('|') + ')';
  }

  function spellings(text, dictionary) {
    const value = japaneseKey(text);
    const keys = Object.keys(dictionary).sort((a, b) => b.length - a.length);
    let pattern = '';
    for (let index = 0; index < value.length;) {
      const key = keys.find(word => value.startsWith(word, index));
      if (key) {
        pattern += alternatives([key, ...dictionary[key]]);
        index += key.length;
      } else pattern += escapePattern(value[index++]);
    }
    return pattern;
  }

  const adjectiveStems = ['おおき', 'ちいさ', 'おいし', 'やさし', 'おもしろ', 'たのし', 'あたらし', 'ふる',
    'たか', 'いそがし', 'かわい', 'うつくし'];

  function japaneseWord(value, { readingIndex, adjective = false, colour = false } = {}) {
    const reading = japaneseKey(value);
    // Match course spellings by lexical reading; reserve partial matches for adjective inflections.
    const examples = (readingIndex?.get(reading) || []).filter(example => !example.ambiguous);
    const choices = [reading, ...examples.map(example => example.written).filter(written => reading !== 'しろ' || (colour ? written === '白' : written !== '白'))];
    if (reading !== 'しろ' || !colour) choices.push(...(kanjiSpellings[reading] || []));
    if (colour && reading === 'しろ') choices.push('白');
    if (adjective) {
      const stem = adjectiveStems.find(part => reading.startsWith(part));
      if (stem) choices.push(...kanjiSpellings[stem].map(written => written + reading.slice(stem.length)));
    }
    return alternatives(choices);
  }

  function readingIndex(kanji) {
    const index = new Map();
    for (const item of kanji) {
      for (const example of item.readings) {
        const { written_form: written, word_reading_kana: reading, meaning_or_context: meaning } = example;
        if (!written || !reading || !/[\p{Script=Han}]/u.test(written) || /[\[\]/]/.test(written + reading)) continue;
        const key = japaneseKey(reading);
        if (!index.has(key)) index.set(key, []);
        const entries = index.get(key);
        if (!entries.some(entry => entry.written === written)) entries.push({ written, reading, meaning });
      }
    }
    for (const entries of index.values()) {
      if (entries.length > 1) {
        // Let explicit course spellings resolve homophones during marking.
        for (const entry of entries) entry.ambiguous = true;
      }
    }
    return index;
  }

  return { englishKey, kana, katakana, japaneseKey, splitForms, englishWords, groupedForms, alternatives,
    spellings, literalSpellings, kanjiSpellings, japaneseWord, readingIndex };
})();
