/** Country and language choices, as the codes the API checks (ISO 3166-1 alpha-2, ISO 639-3). */

// The 249 codes pycountry knows, so every choice is one the API accepts.
const COUNTRY_CODES =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW";

export type Choice = { id: string; name: string };

const regionName = new Intl.DisplayNames(["en"], { type: "region" });

export const COUNTRIES: Choice[] = COUNTRY_CODES.split(" ")
  .map((id) => ({ id, name: regionName.of(id) ?? id }))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));

// shortcut: languages common in ICRISAT's regions only; any other ISO 639-3 code can be typed in.
export const LANGUAGES: Choice[] = ([
  ["eng", "English"], ["fra", "French"], ["por", "Portuguese"], ["spa", "Spanish"], ["ara", "Arabic"],
  ["amh", "Amharic"], ["orm", "Oromo"], ["tir", "Tigrinya"], ["som", "Somali"], ["swa", "Swahili"],
  ["hau", "Hausa"], ["yor", "Yoruba"], ["ibo", "Igbo"], ["ful", "Fulah"], ["bam", "Bambara"],
  ["mos", "Mossi"], ["wol", "Wolof"], ["lug", "Ganda"], ["kin", "Kinyarwanda"], ["nya", "Chichewa"],
  ["sna", "Shona"], ["zul", "Zulu"], ["mlg", "Malagasy"], ["hin", "Hindi"], ["tel", "Telugu"],
  ["tam", "Tamil"], ["kan", "Kannada"], ["mar", "Marathi"], ["ben", "Bengali"], ["urd", "Urdu"],
  ["nep", "Nepali"],
] as const).map(([id, name]) => ({ id, name }));
