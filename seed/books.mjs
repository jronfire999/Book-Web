// Development sample data. Titles/authors are public-domain works; the PDF *contents* are generated sample text
// (clearly labelled "sample edition"), so the library can be demonstrated without shipping copyrighted books.
export const CATEGORIES = [
  { slug: 'fiction', name: 'Fiction & Novels', desc: 'Novels and short stories, classic and modern.' },
  { slug: 'classics', name: 'Classics', parent: 'fiction', desc: 'Enduring works of literature.' },
  { slug: 'mystery', name: 'Mystery & Adventure', parent: 'fiction', desc: 'Detectives, puzzles and perilous journeys.' },
  { slug: 'science', name: 'Science & Technology', desc: 'Discovery, nature and the machinery of the world.' },
  { slug: 'mathematics', name: 'Mathematics', parent: 'science', desc: 'Numbers, shapes and proofs.' },
  { slug: 'history', name: 'History', desc: 'Empires, wars and the people who lived through them.' },
  { slug: 'education', name: 'Education', desc: 'Textbooks, primers and the philosophy of learning.' },
  { slug: 'islamic', name: 'Islamic Books', desc: 'Classical and reflective works from the Islamic tradition.' },
  { slug: 'biography', name: 'Biography', desc: 'Lives, told in their own words and others’.' },
];

// hue: cover colour; size: [w,h] inches; ch: chapters; series: [name, no]
const B = (o) => ({ size: [5.5, 8.25], ch: 6, lang: 'English', ...o });
export const BOOKS = [
  B({ slug: 'pride-prejudice', title: 'Pride and Prejudice', author: 'Jane Austen', year: 1813, cat: 'fiction', sub: 'classics', hue: 18, ch: 9, featured: 1, views: 940, theme: 'drawing-room', tags: ['romance', 'england', 'society'], desc: 'Elizabeth Bennet navigates manners, money and misjudgement in Regency England in one of literature’s sharpest comedies of character.' }),
  B({ slug: 'frankenstein', title: 'Frankenstein', subtitle: 'or, The Modern Prometheus', author: 'Mary Shelley', year: 1818, cat: 'fiction', sub: 'classics', hue: 140, ch: 8, views: 760, theme: 'gothic', tags: ['gothic', 'science', 'horror'], desc: 'A young scientist’s ambition creates life — and a loneliness that cannot be undone.' }),
  B({ slug: 'dracula', title: 'Dracula', author: 'Bram Stoker', year: 1897, cat: 'fiction', sub: 'classics', hue: 350, ch: 9, views: 690, theme: 'gothic', tags: ['gothic', 'horror', 'epistolary'], desc: 'Letters, diaries and telegrams chase an ancient count from Transylvania to London.' }),
  B({ slug: 'time-machine', title: 'The Time Machine', author: 'H. G. Wells', year: 1895, cat: 'fiction', sub: 'classics', hue: 205, ch: 6, views: 520, theme: 'science', tags: ['science fiction', 'time travel'], desc: 'An inventor travels to the year 802,701 and finds a future more unsettling than any he imagined.' }),
  B({ slug: 'great-expectations', title: 'Great Expectations', author: 'Charles Dickens', year: 1861, cat: 'fiction', sub: 'classics', hue: 32, ch: 10, views: 430, theme: 'drawing-room', tags: ['coming of age', 'victorian'], desc: 'Pip’s rise from the marshes of Kent is shadowed by a secret benefactor and a heart that learns too late.' }),
  B({ slug: 'jane-eyre', title: 'Jane Eyre', author: 'Charlotte Brontë', year: 1847, cat: 'fiction', sub: 'classics', hue: 275, ch: 9, views: 610, theme: 'gothic', tags: ['romance', 'gothic'], desc: 'An orphaned governess insists on dignity, independence and love on equal terms.' }),
  B({ slug: 'moby-dick', title: 'Moby-Dick', subtitle: 'or, The Whale', author: 'Herman Melville', year: 1851, cat: 'fiction', sub: 'classics', hue: 195, ch: 8, size: [6, 9], views: 380, theme: 'sea', tags: ['sea', 'adventure', 'obsession'], desc: 'Captain Ahab’s hunt for the white whale becomes a vast meditation on obsession and the sea.' }),

  B({ slug: 'study-in-scarlet', title: 'A Study in Scarlet', author: 'Arthur Conan Doyle', year: 1887, cat: 'fiction', sub: 'mystery', hue: 0, ch: 6, series: ['Sherlock Holmes', 1], views: 570, theme: 'detective', tags: ['detective', 'london'], desc: 'The first meeting of Holmes and Watson, and a case that begins with a single word written in blood.' }),
  B({ slug: 'sign-of-four', title: 'The Sign of the Four', author: 'Arthur Conan Doyle', year: 1890, cat: 'fiction', sub: 'mystery', hue: 12, ch: 6, series: ['Sherlock Holmes', 2], views: 480, theme: 'detective', tags: ['detective', 'treasure'], desc: 'A mysterious pearl, a missing father and a treasure with a terrible history.' }),
  B({ slug: 'adventures-holmes', title: 'The Adventures of Sherlock Holmes', author: 'Arthur Conan Doyle', year: 1892, cat: 'fiction', sub: 'mystery', hue: 24, ch: 8, series: ['Sherlock Holmes', 3], featured: 1, views: 820, theme: 'detective', tags: ['detective', 'short stories'], desc: 'Twelve short cases, each a small masterpiece of observation and deduction.' }),
  B({ slug: 'hound-baskervilles', title: 'The Hound of the Baskervilles', author: 'Arthur Conan Doyle', year: 1902, cat: 'fiction', sub: 'mystery', hue: 95, ch: 8, series: ['Sherlock Holmes', 4], views: 710, theme: 'detective', tags: ['detective', 'moor'], desc: 'A family curse, a spectral hound and the fog-bound moors of Devonshire.' }),

  ...[['The Wonderful Wizard of Oz', 1900, 'A Kansas girl and her dog are carried by a cyclone to a land of witches, wonders and a very ordinary wizard.'],
    ['The Marvelous Land of Oz', 1904, 'Tip, a boy raised by a witch, flees with a pumpkin-headed scarecrow-man and discovers who he really is.'],
    ['Ozma of Oz', 1907, 'Dorothy washes ashore in the strange land of Ev and meets a mechanical man named Tik-Tok.'],
    ['Dorothy and the Wizard in Oz', 1908, 'An earthquake swallows Dorothy and sends her to the underground land of the Mangaboos.'],
    ['The Road to Oz', 1909, 'A wandering Shaggy Man leads Dorothy down a road that keeps growing stranger.'],
    ['The Emerald City of Oz', 1910, 'Dorothy’s family moves to Oz as an army plots to invade it.'],
    ['The Patchwork Girl of Oz', 1913, 'A quilted girl springs to life as a boy searches for a cure for a stone-frozen uncle.']]
    .map(([title, year, desc], i) => B({ slug: 'oz-' + (i + 1), title, author: 'L. Frank Baum', year, cat: 'fiction', sub: 'classics', hue: 120 + i * 24, ch: 5, series: ['The Oz Books', i + 1], views: 330 - i * 20, theme: 'fairy', tags: ['fantasy', 'children', 'oz'], desc, featured: i === 0 ? 1 : 0 })),

  B({ slug: 'origin-species', title: 'On the Origin of Species', author: 'Charles Darwin', year: 1859, cat: 'science', hue: 85, ch: 10, size: [6, 9], views: 650, theme: 'nature', tags: ['evolution', 'biology'], math: false, desc: 'The book that reframed life on Earth: variation, struggle and natural selection.' }),
  B({ slug: 'relativity', title: 'Relativity', subtitle: 'The Special and General Theory', author: 'Albert Einstein', year: 1916, cat: 'science', hue: 225, ch: 7, views: 590, theme: 'physics', math: true, tags: ['physics', 'relativity'], desc: 'Einstein’s own account, for the general reader, of space, time and gravity.' }),
  B({ slug: 'elements-geometry', title: 'Elements of Geometry', subtitle: 'A Sample Workbook', author: 'Euclid', year: -300, cat: 'science', sub: 'mathematics', hue: 45, ch: 6, size: [8.27, 5.83], views: 270, theme: 'math', math: true, tags: ['geometry', 'proofs'], desc: 'Definitions, postulates and propositions — with equations, tables and figures — in a landscape workbook layout.' }),
  B({ slug: 'electricity-magnetism', title: 'A Treatise on Electricity', author: 'Michael Faraday', year: 1855, cat: 'science', hue: 175, ch: 6, views: 210, theme: 'physics', math: true, tags: ['physics', 'electricity'], desc: 'Experimental researches that taught the world how current and magnetism are bound together.' }),

  B({ slug: 'histories-herodotus', title: 'The Histories', author: 'Herodotus', year: -430, cat: 'history', hue: 38, ch: 9, size: [6, 9], views: 340, theme: 'history', tags: ['ancient', 'greece', 'persia'], desc: 'The first great narrative of the Greco-Persian Wars, with digressions on every people he met.' }),
  B({ slug: 'gallic-war', title: 'Commentaries on the Gallic War', author: 'Julius Caesar', year: -50, cat: 'history', hue: 8, ch: 7, views: 250, theme: 'history', tags: ['rome', 'war'], desc: 'Caesar’s own terse, vivid report of eight years of campaigning in Gaul.' }),
  B({ slug: 'art-of-war', title: 'The Art of War', author: 'Sun Tzu', year: -500, cat: 'history', hue: 355, ch: 6, size: [5, 7.5], views: 880, featured: 1, theme: 'history', tags: ['strategy', 'china'], desc: 'Thirteen short chapters on strategy that have outlived every army they were written for.' }),

  B({ slug: 'democracy-education', title: 'Democracy and Education', author: 'John Dewey', year: 1916, cat: 'education', hue: 160, ch: 7, views: 190, theme: 'education', tags: ['pedagogy', 'philosophy'], desc: 'An introduction to the philosophy of education: learning as growth, experience and shared life.' }),
  B({ slug: 'algebra-primer', title: 'Elements of Algebra', subtitle: 'A Student’s Primer', author: 'Leonhard Euler', year: 1770, cat: 'education', sub: 'mathematics', hue: 215, ch: 6, views: 300, theme: 'math', math: true, tags: ['algebra', 'textbook'], desc: 'A patient, example-driven path from arithmetic to equations, with worked tables and exercises.' }),
  B({ slug: 'bangla-primer', title: 'বাংলা শিক্ষা', subtitle: 'Bengali Reading Primer (sample)', author: 'নমুনা সংস্করণ', year: 2024, lang: 'Bengali', cat: 'education', hue: 150, ch: 6, views: 410, theme: 'bn', tags: ['bengali', 'primer'], featured: 1, desc: 'একটি নমুনা বাংলা পাঠ্যবই — বাংলা ও ইংরেজি লেখা একসাথে সঠিকভাবে প্রদর্শনের পরীক্ষার জন্য।' }),

  B({ slug: 'alchemy-happiness', title: 'The Alchemy of Happiness', author: 'Al-Ghazali', year: 1100, cat: 'islamic', hue: 168, ch: 6, views: 500, theme: 'reflection', tags: ['sufism', 'ethics'], desc: 'A classical treatise on knowing the self, knowing God and the cultivation of the heart.' }),
  B({ slug: 'ibn-battuta', title: 'The Travels of Ibn Battuta', author: 'Ibn Battuta', year: 1355, cat: 'islamic', sub: 'classics', hue: 28, ch: 9, size: [6, 9], views: 460, theme: 'travel', tags: ['travel', 'medieval'], desc: 'Three decades and 75,000 miles: a Moroccan scholar’s journey across the medieval world.' }),
  B({ slug: 'muqaddimah', title: 'The Muqaddimah', subtitle: 'An Introduction to History', author: 'Ibn Khaldun', year: 1377, cat: 'islamic', sub: 'classics', hue: 200, ch: 8, size: [6, 9], views: 390, theme: 'history', tags: ['history', 'sociology'], desc: 'A foundational work of social theory that asks why civilisations rise and fall.' }),

  B({ slug: 'franklin-autobiography', title: 'The Autobiography of Benjamin Franklin', author: 'Benjamin Franklin', year: 1791, cat: 'biography', hue: 15, ch: 7, views: 360, theme: 'biography', tags: ['memoir', 'america'], desc: 'A printer’s son recounts his rise through thrift, curiosity and relentless self-improvement.' }),
  B({ slug: 'douglass-narrative', title: 'Narrative of the Life of Frederick Douglass', author: 'Frederick Douglass', year: 1845, cat: 'biography', hue: 250, ch: 6, views: 520, theme: 'biography', tags: ['memoir', 'abolition'], desc: 'An escaped slave’s clear-eyed account of bondage, literacy and freedom.' }),
  B({ slug: 'up-from-slavery', title: 'Up from Slavery', author: 'Booker T. Washington', year: 1901, cat: 'biography', hue: 62, ch: 7, views: 280, theme: 'biography', tags: ['memoir', 'education'], desc: 'The autobiography of an educator who built Tuskegee Institute from almost nothing.' }),
];

export const COLLECTIONS = [
  { slug: 'sherlock-holmes', name: 'Sherlock Holmes', kind: 'series', desc: 'The great detective’s cases in reading order — from the first meeting at Baker Street to the moors of Devonshire.' },
  { slug: 'the-oz-books', name: 'The Oz Books', kind: 'series', desc: 'Seven journeys to the Land of Oz, in the order Baum wrote them. Begin with the Wizard; end with the Patchwork Girl.' },
  { slug: 'gothic-nights', name: 'Gothic Nights', kind: 'collection', desc: 'Three novels for long winter evenings: monsters, castles and moral shadows.', books: ['frankenstein', 'dracula', 'jane-eyre'] },
  { slug: 'lives-and-memoirs', name: 'Lives & Memoirs', kind: 'collection', desc: 'First-person lives that shaped how we think about work, freedom and learning.', books: ['franklin-autobiography', 'douglass-narrative', 'up-from-slavery'] },
];

export const SHELVES = [
  { title: 'Continue Reading', rule: { type: 'continue' }, desc: 'Pick up right where you left off.' },
  { title: 'Featured Books', rule: { type: 'featured' }, featured: 1, desc: 'Specially selected by our librarians.' },
  { title: 'Popular Books', rule: { type: 'popular' }, desc: 'What readers open most.' },
  { title: 'Recently Added', rule: { type: 'recent' }, desc: 'Fresh on the shelves.' },
  { title: 'Fiction & Novels', rule: { type: 'category', slug: 'fiction' }, order: 'title' },
  { title: 'Science & Technology', rule: { type: 'category', slug: 'science' }, order: 'title' },
  { title: 'History', rule: { type: 'category', slug: 'history' }, order: 'title' },
  { title: 'Education', rule: { type: 'category', slug: 'education' }, order: 'title' },
  { title: 'Islamic Books', rule: { type: 'category', slug: 'islamic' }, order: 'title' },
  { title: 'Biography', rule: { type: 'category', slug: 'biography' }, order: 'title' },
  { title: 'Collections & Book Series', rule: { type: 'collections' }, desc: 'Complete series, in reading order.' },
  { title: 'Recommended For You', rule: { type: 'recommended' }, desc: 'Based on what you read and love.' },
];
