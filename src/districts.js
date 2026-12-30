// The 75 districts of Uttar Pradesh: how each is saved, and its Hindi name.
export const DISTRICTS = {
  Agra: 'आगरा', Aligarh: 'अलीगढ़', 'Ambedkar Nagar': 'अंबेडकर नगर', Amethi: 'अमेठी', Amroha: 'अमरोहा', Auraiya: 'औरैया', Ayodhya: 'अयोध्या', Azamgarh: 'आज़मगढ़',
  Baghpat: 'बागपत', Bahraich: 'बहराइच', Ballia: 'बलिया', Balrampur: 'बलरामपुर', Banda: 'बांदा', Barabanki: 'बाराबंकी', Bareilly: 'बरेली', Basti: 'बस्ती', Bhadohi: 'भदोही', Bijnor: 'बिजनौर', Budaun: 'बदायूँ', Bulandshahr: 'बुलंदशहर',
  Chandauli: 'चंदौली', Chitrakoot: 'चित्रकूट', Deoria: 'देवरिया', Etah: 'एटा', Etawah: 'इटावा', Farrukhabad: 'फ़र्रुख़ाबाद', Fatehpur: 'फ़तेहपुर', Firozabad: 'फ़िरोज़ाबाद',
  'Gautam Buddha Nagar': 'गौतम बुद्ध नगर', Ghaziabad: 'ग़ाज़ियाबाद', Ghazipur: 'ग़ाज़ीपुर', Gonda: 'गोंडा', Gorakhpur: 'गोरखपुर', Hamirpur: 'हमीरपुर', Hapur: 'हापुड़', Hardoi: 'हरदोई', Hathras: 'हाथरस',
  Jalaun: 'जालौन', Jaunpur: 'जौनपुर', Jhansi: 'झांसी', Kannauj: 'कन्नौज', 'Kanpur Dehat': 'कानपुर देहात', 'Kanpur Nagar': 'कानपुर नगर', Kasganj: 'कासगंज', Kaushambi: 'कौशांबी', Kushinagar: 'कुशीनगर',
  'Lakhimpur Kheri': 'लखीमपुर खीरी', Lalitpur: 'ललितपुर', Lucknow: 'लखनऊ', Maharajganj: 'महराजगंज', Mahoba: 'महोबा', Mainpuri: 'मैनपुरी', Mathura: 'मथुरा', Mau: 'मऊ', Meerut: 'मेरठ', Mirzapur: 'मिर्ज़ापुर', Moradabad: 'मुरादाबाद', Muzaffarnagar: 'मुज़फ़्फ़रनगर',
  Pilibhit: 'पीलीभीत', Pratapgarh: 'प्रतापगढ़', Prayagraj: 'प्रयागराज', Raebareli: 'रायबरेली', Rampur: 'रामपुर', Saharanpur: 'सहारनपुर', Sambhal: 'संभल', 'Sant Kabir Nagar': 'संत कबीर नगर', Shahjahanpur: 'शाहजहाँपुर', Shamli: 'शामली', Shravasti: 'श्रावस्ती', Siddharthnagar: 'सिद्धार्थनगर', Sitapur: 'सीतापुर', Sonbhadra: 'सोनभद्र', Sultanpur: 'सुल्तानपुर',
  Unnao: 'उन्नाव', Varanasi: 'वाराणसी',
};
/** Other names people type for a district. */
const ALSO = { allahabad: 'Prayagraj', इलाहाबाद: 'Prayagraj', faizabad: 'Ayodhya', फैजाबाद: 'Ayodhya', noida: 'Gautam Buddha Nagar', नोएडा: 'Gautam Buddha Nagar', banaras: 'Varanasi', benares: 'Varanasi', kashi: 'Varanasi', बनारस: 'Varanasi', काशी: 'Varanasi' };
/** Ignores the spelling differences people skip when typing Hindi: the dot below a letter, and ँ or ं. */
const plain = (s) => s.toLowerCase().normalize('NFD').replace(/\u093c/g, '').replace(/ँ/g, 'ं');
const HINDI = Object.entries(DISTRICTS).map(([en, hi]) => [en, plain(hi)]);
/** The saved name for a district however its capitals were typed, or undefined. */
export const district = (v) => Object.keys(DISTRICTS).find((d) => d.toLowerCase() === String(v ?? '').trim().toLowerCase());
/** Districts that a searched word could mean, beyond the saved English name itself. */
export const districtsFor = (word) => { const w = plain(word); return w.length < 2 ? [] : [...new Set([...HINDI.filter(([, hi]) => hi.includes(w)).map(([en]) => en), ...Object.keys(ALSO).filter((a) => plain(a) === w).map((a) => ALSO[a])])]; };
