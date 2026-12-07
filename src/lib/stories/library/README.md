# Nani's story library

43 stories, each in its own file in this folder (`<id>.json`), plus `index.json`.

These are **our own retellings** of traditional tales (Panchatantra, Jataka and Indian folk
tales). The tales themselves are centuries old and free to retell; the wording on websites and
in books belongs to their writers, so we don't copy it. Each retelling keeps the traditional
events and moral, told simply for children aged about 4–12.

## How Nani uses them
- The agent loads every `*.json` file here when it starts.
- Nani offers only stories the child is old enough for (`age_min` ≤ `CHILD_AGE`) and, unless
  `NANI_ALL_STORIES=1`, only bedtime-friendly ones (`bedtime: true`). The 5 sad or dark ones are
  left out by default.
- She tells a story part by part, one part per turn, with a small question after each.
- She never invents a story that isn't in the library.

## Adding or editing a story
1. Edit or add a block in one of the files in `source/` (copy an existing block; one block per story).
2. Run `uv run python scripts/build_library.py stories/source stories`
3. It checks every story (all fields present, 4–8 parts, a valid mood) and rewrites the JSON files.

Fields: `id`, `title`, `title_hi`, `collection`, `themes`, `mood` (gentle, funny, exciting,
surprising, sad or dark), `bedtime`, `age_min`, `minutes`, `characters`, `summary`,
`parts`, `moral`, `moral_hi`, `quiz` (question | answer), and an optional `note`
(how to handle a sad or scary moment).

**Before showing this to parents, have a grown-up read every story once.** That review is what
"vetted stories" means in the pitch.

## The stories

| # | Title | Hindi | id | Source | Mood | Bedtime | Age |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | The Monkey and the Crocodile | बंदर और मगरमच्छ | `monkey_crocodile` | Panchatantra | exciting | yes | 5+ |
| 2 | The Stork and the Crab | बगुला और केकड़ा | `stork_crab` | Panchatantra | exciting | yes | 6+ |
| 3 | The Cat's Judgement | बिल्ली का न्याय | `cats_judgement` | Panchatantra | surprising | yes | 6+ |
| 4 | The Musical Donkey | गाने वाला गधा | `musical_donkey` | Panchatantra | funny | yes | 5+ |
| 5 | The Foolish Lion and the Clever Rabbit | शेर और चतुर खरगोश | `lion_rabbit` | Panchatantra | exciting | yes | 5+ |
| 6 | The Loyal Mongoose | वफ़ादार नेवला | `loyal_mongoose` | Panchatantra | sad | no | 8+ |
| 7 | The Brahmin's Dream | ब्राह्मण का सपना | `brahmins_dream` | Panchatantra | funny | yes | 5+ |
| 8 | Union is Strength | एकता में बल है | `union_is_strength` | Panchatantra | gentle | yes | 4+ |
| 9 | The Tiger, the Brahmin and the Jackal | बाघ, ब्राह्मण और सियार | `tiger_brahmin_jackal` | Indian folk tale | exciting | yes | 6+ |
| 10 | The Elephants and the Mice | हाथी और चूहे | `elephants_mice` | Panchatantra | gentle | yes | 4+ |
| 11 | The Mice That Ate Iron | लोहा खाने वाले चूहे | `mice_ate_iron` | Panchatantra | funny | yes | 6+ |
| 12 | The Tortoise and the Geese | बातूनी कछुआ | `tortoise_geese` | Panchatantra | gentle | yes | 5+ |
| 13 | The Brahmin and the Crooks | ब्राह्मण और ठग | `brahmin_crooks` | Panchatantra | funny | yes | 6+ |
| 14 | The Lion That Sprang to Life | शेर को जिंदा करने वाले विद्वान | `lion_sprang_to_life` | Panchatantra | exciting | yes | 8+ |
| 15 | The Blue Jackal | नीला सियार | `blue_jackal` | Panchatantra | funny | yes | 5+ |
| 16 | The Three Fishes | तीन मछलियाँ | `three_fishes` | Panchatantra | gentle | yes | 5+ |
| 17 | The Unforgiving Monkey | बदला लेने वाला बंदर | `unforgiving_monkey` | Panchatantra | dark | no | 10+ |
| 18 | The Princess and the Two Snakes | राजकुमारी और दो साँप | `two_snakes` | Panchatantra | exciting | yes | 7+ |
| 19 | The Trickster Disciple | धोखेबाज़ शिष्य | `trickster_disciple` | Panchatantra | gentle | yes | 7+ |
| 20 | The Jackal and the Drum | सियार और ढोल | `jackal_drum` | Panchatantra | funny | yes | 4+ |
| 21 | The Greedy Bird | लालची चिड़िया | `greedy_bird` | Indian folk tale | gentle | yes | 5+ |
| 22 | The Loyal Camel | भोला ऊँट | `loyal_camel` | Panchatantra | sad | no | 9+ |
| 23 | The Sick Old Stag | बीमार बूढ़ा हिरण | `old_stag` | Fable | gentle | yes | 6+ |
| 24 | The Elephant and the Dog | हाथी और कुत्ता | `elephant_dog` | Jataka tale | gentle | yes | 4+ |
| 25 | The Elephant and the Sparrows | हाथी और गौरैया | `elephant_sparrows` | Panchatantra | exciting | yes | 6+ |
| 26 | The Cave That Talked | बोलने वाली गुफा | `cave_that_talked` | Panchatantra | funny | yes | 5+ |
| 27 | The Frogs That Rode a Snake | साँप की सवारी करने वाले मेंढक | `frogs_rode_snake` | Panchatantra | dark | no | 8+ |
| 28 | The Warrior Potter | कुम्हार योद्धा | `warrior_potter` | Panchatantra | funny | yes | 6+ |
| 29 | The Four Learned Fools | चार मूर्ख विद्वान | `four_learned_fools` | Panchatantra | funny | yes | 7+ |
| 30 | Shandili and the Sesame Seeds | शांडिली और तिल | `sesame_seeds` | Panchatantra | gentle | yes | 6+ |
| 31 | The Camel With a Bell | घंटी वाला ऊँट | `camel_with_bell` | Panchatantra | sad | no | 7+ |
| 32 | The War of the Crows and the Owls | कौवे और उल्लू | `crows_owls` | Panchatantra | exciting | yes | 8+ |
| 33 | The Little Birds and the Sea | टिटहरी और समुद्र | `tittibha_sea` | Panchatantra | exciting | yes | 5+ |
| 34 | The Fighting Goats and the Jackal | लड़ते मेढ़े और सियार | `goats_jackal` | Panchatantra | funny | yes | 5+ |
| 35 | The Monkey and the Wedge | बंदर और कील | `monkey_wedge` | Panchatantra | funny | yes | 5+ |
| 36 | The Jackal's Clever Strategy | चालाक सियार | `jackal_strategy` | Panchatantra | funny | yes | 6+ |
| 37 | The Jackal Raised by a Lioness | शेरनी और सियार का बच्चा | `lioness_young_jackal` | Panchatantra | gentle | yes | 6+ |
| 38 | The Mouse Maiden | चुहिया की शादी | `mouse_maid` | Panchatantra | funny | yes | 5+ |
| 39 | The Bird and the Monkeys | चिड़िया और बंदर | `bird_monkeys` | Panchatantra | gentle | yes | 5+ |
| 40 | The Hermit and the Mouse | साधु और चूहा | `hermit_mouse` | Panchatantra | gentle | yes | 6+ |
| 41 | The Lion and the Four Bulls | शेर और चार बैल | `bulls_lion` | Fable | gentle | yes | 5+ |
| 42 | The Four Friends and the Hunter | चार दोस्त और शिकारी | `four_friends_hunter` | Panchatantra | exciting | yes | 4+ |
| 43 | The Thirsty Crow | प्यासा कौवा | `thirsty_crow` | Indian folk tale | gentle | yes | 3+ |

The list of 42 tales follows the collection on tell-a-tale.com; the text is our own.
