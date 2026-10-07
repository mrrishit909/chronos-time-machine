// Every fact in the dataset cites one of these. "britannica" citations name the entry (Cite.e) that states the fact.
import type { Source } from "../../packages/domain/src/types.ts";

export const SOURCES: Source[] = [
  { id: "britannica", kind: "reference", citation: "Encyclopaedia Britannica (online edition). Encyclopaedia Britannica, Inc. Entry named in each citation." },
  { id: "shaw2000", kind: "reference", citation: "Shaw, I. (ed.) (2000). The Oxford History of Ancient Egypt. Oxford University Press. Chronology." },
  { id: "cline2014", kind: "reference", citation: "Cline, E. H. (2014). 1177 B.C.: The Year Civilization Collapsed. Princeton University Press." },
  { id: "hanshu", kind: "primary", citation: "Ban Gu et al. Book of Han (Hanshu), completed c. 111 CE. Treatise on geography (census of 2 CE) and annals." },
  { id: "houhanshu", kind: "primary", citation: "Fan Ye. Book of the Later Han (Hou Hanshu), 5th century CE. 'Account of the Western Regions' (Daqin)." },
  { id: "morris2010", kind: "reference", citation: "Morris, I. (2010). Why the West Rules - For Now. Farrar, Straus and Giroux; and its supporting 'Social Development' materials." },
  { id: "modelski2003", kind: "reference", citation: "Modelski, G. (2003). World Cities: -3000 to 2000. Faros 2000, Washington DC." },
  { id: "chandler1987", kind: "reference", citation: "Chandler, T. (1987). Four Thousand Years of Urban Growth: An Historical Census. Edwin Mellen Press." },
  { id: "wikiCities", kind: "compilation", licence: "CC BY-SA 4.0", citation: "Wikipedia contributors. 'List of largest cities throughout history', wikitext snapshot of 2026-10-06 (data/raw), tabulating Morris (2010), Modelski (2003) and Chandler (1987)." },
  { id: "taagepera", kind: "reference", citation: "Taagepera, R. (1978, 1979, 1997). Size and duration of empires (Social Science Research 7, 1978; Social Science History 3, 1979); Expansion and contraction patterns of large polities (International Studies Quarterly 41, 1997)." },
  { id: "wikiEmpires", kind: "compilation", licence: "CC BY-SA 4.0", citation: "Wikipedia contributors. 'List of largest empires', wikitext snapshot of 2026-10-06 (data/raw), tabulating Taagepera and other area estimates." },
  { id: "slavevoyages", kind: "dataset", citation: "Trans-Atlantic Slave Trade Database. SlaveVoyages (slavevoyages.org), Emory University and partners." },
  { id: "naturalEarth", kind: "dataset", licence: "public domain", citation: "Natural Earth 1:50m land polygons (naturalearthdata.com), via github.com/nvkelso/natural-earth-vector." },
  { id: "illustrative", kind: "repository", citation: "Illustrative boundary drawn for this repository: a rough outline of the territory described by the cited entries, clipped to modern coastlines. Not a historical map." },
];
