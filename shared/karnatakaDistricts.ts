export interface KarnatakaDistrict {
  id: number;
  name: string;
  hqCity: string;
  taluks: string[];
  lat: number;
  lng: number;
  region: 'Bengaluru' | 'Mysuru' | 'Belagavi' | 'Kalaburagi' | 'Coastal & Malnad';
}

export const KARNATAKA_DISTRICTS: KarnatakaDistrict[] = [
  { id: 1, name: 'Bagalkot', hqCity: 'Bagalkot', taluks: ['Bagalkot', 'Badami', 'Bilagi', 'Hungund', 'Jamkhandi', 'Mudhol'], lat: 16.1691, lng: 75.6615, region: 'Belagavi' },
  { id: 2, name: 'Ballari', hqCity: 'Ballari', taluks: ['Ballari', 'Kurugodu', 'Sandur', 'Siruguppa', 'Kampli'], lat: 15.1394, lng: 76.9214, region: 'Kalaburagi' },
  { id: 3, name: 'Belagavi', hqCity: 'Belagavi', taluks: ['Belagavi', 'Athani', 'Bailhongal', 'Chikkodi', 'Gokak', 'Khanapur', 'Saundatti'], lat: 15.8497, lng: 74.4977, region: 'Belagavi' },
  { id: 4, name: 'Bengaluru Rural', hqCity: 'Devanahalli', taluks: ['Devanahalli', 'Doddaballapura', 'Hosakote', 'Nelamangala'], lat: 13.2473, lng: 77.7124, region: 'Bengaluru' },
  { id: 5, name: 'Bengaluru Urban', hqCity: 'Bengaluru', taluks: ['Bengaluru North', 'Bengaluru South', 'Bengaluru East', 'Anekal', 'Yelahanka'], lat: 12.9716, lng: 77.5946, region: 'Bengaluru' },
  { id: 6, name: 'Bidar', hqCity: 'Bidar', taluks: ['Bidar', 'Aurad', 'Basavakalyan', 'Bhalki', 'Humnabad'], lat: 17.9104, lng: 77.5199, region: 'Kalaburagi' },
  { id: 7, name: 'Chamarajanagar', hqCity: 'Chamarajanagar', taluks: ['Chamarajanagar', 'Gundlupet', 'Kollegal', 'Yelandur', 'Hanur'], lat: 11.9261, lng: 76.9437, region: 'Mysuru' },
  { id: 8, name: 'Chikkaballapur', hqCity: 'Chikkaballapur', taluks: ['Chikkaballapur', 'Bagepalli', 'Chintamani', 'Gauribidanur', 'Gudibanda', 'Sidlaghatta'], lat: 13.4355, lng: 77.7315, region: 'Bengaluru' },
  { id: 9, name: 'Chikkamagaluru', hqCity: 'Chikkamagaluru', taluks: ['Chikkamagaluru', 'Kadur', 'Koppa', 'Mudigere', 'Narasimharajapura', 'Sringeri', 'Tarikere'], lat: 13.3161, lng: 75.7720, region: 'Coastal & Malnad' },
  { id: 10, name: 'Chitradurga', hqCity: 'Chitradurga', taluks: ['Chitradurga', 'Challakere', 'Hiriyur', 'Holalkere', 'Hosadurga', 'Molakalmuru'], lat: 14.2251, lng: 76.3980, region: 'Bengaluru' },
  { id: 11, name: 'Dakshina Kannada', hqCity: 'Mangaluru', taluks: ['Mangaluru', 'Bantwal', 'Belthangady', 'Puttur', 'Sullia', 'Moodabidri'], lat: 12.9141, lng: 74.8560, region: 'Coastal & Malnad' },
  { id: 12, name: 'Davanagere', hqCity: 'Davanagere', taluks: ['Davanagere', 'Channagiri', 'Harihara', 'Honnali', 'Jagalur'], lat: 14.4644, lng: 75.9218, region: 'Bengaluru' },
  { id: 13, name: 'Dharwad', hqCity: 'Hubballi-Dharwad', taluks: ['Dharwad', 'Hubballi', 'Kalghatgi', 'Kundgol', 'Navalgund'], lat: 15.4589, lng: 75.0078, region: 'Belagavi' },
  { id: 14, name: 'Gadag', hqCity: 'Gadag-Betageri', taluks: ['Gadag', 'Mundargi', 'Nargund', 'Ron', 'Shirhatti'], lat: 15.4315, lng: 75.6355, region: 'Belagavi' },
  { id: 15, name: 'Kalaburagi', hqCity: 'Kalaburagi', taluks: ['Kalaburagi', 'Afzalpur', 'Aland', 'Chincholi', 'Chittapur', 'Jevargi', 'Sedam'], lat: 17.3297, lng: 76.8343, region: 'Kalaburagi' },
  { id: 16, name: 'Hassan', hqCity: 'Hassan', taluks: ['Hassan', 'Alur', 'Arkalgud', 'Arsikere', 'Belur', 'Channarayapatna', 'Holenarasipura', 'Sakleshpur'], lat: 13.0068, lng: 76.0996, region: 'Mysuru' },
  { id: 17, name: 'Haveri', hqCity: 'Haveri', taluks: ['Haveri', 'Byadgi', 'Hangal', 'Hirekerur', 'Ranebennur', 'Savanur', 'Shiggaon'], lat: 14.7951, lng: 75.3991, region: 'Belagavi' },
  { id: 18, name: 'Kodagu', hqCity: 'Madikeri', taluks: ['Madikeri', 'Somwarpet', 'Virajpet', 'Kushalnagar', 'Ponnampet'], lat: 12.4244, lng: 75.7382, region: 'Coastal & Malnad' },
  { id: 19, name: 'Kolar', hqCity: 'Kolar', taluks: ['Kolar', 'Bangarapet', 'K.G.F.', 'Malur', 'Mulbagal', 'Srinivaspur'], lat: 13.1362, lng: 78.1291, region: 'Bengaluru' },
  { id: 20, name: 'Koppal', hqCity: 'Koppal', taluks: ['Koppal', 'Gangavati', 'Kushtagi', 'Yelburga'], lat: 15.3505, lng: 76.1548, region: 'Kalaburagi' },
  { id: 21, name: 'Mandya', hqCity: 'Mandya', taluks: ['Mandya', 'Krishnarajpet', 'Maddur', 'Malavalli', 'Nagamangala', 'Pandavapura', 'Srirangapatna'], lat: 12.5218, lng: 76.8951, region: 'Mysuru' },
  { id: 22, name: 'Mysuru', hqCity: 'Mysuru', taluks: ['Mysuru', 'Hunsur', 'Krishnarajanagara', 'Nanjangud', 'Periyapatna', 'T. Narasipura'], lat: 12.2958, lng: 76.6394, region: 'Mysuru' },
  { id: 23, name: 'Raichur', hqCity: 'Raichur', taluks: ['Raichur', 'Devadurga', 'Lingsugur', 'Manvi', 'Sindhanur'], lat: 16.2120, lng: 77.3439, region: 'Kalaburagi' },
  { id: 24, name: 'Ramanagara', hqCity: 'Ramanagara', taluks: ['Ramanagara', 'Channapatna', 'Kanakapura', 'Magadi'], lat: 12.7159, lng: 77.2814, region: 'Bengaluru' },
  { id: 25, name: 'Shivamogga', hqCity: 'Shivamogga', taluks: ['Shivamogga', 'Bhadravati', 'Hosanagara', 'Sagara', 'Shikaripura', 'Soraba', 'Thirthahalli'], lat: 13.9299, lng: 75.5681, region: 'Coastal & Malnad' },
  { id: 26, name: 'Tumakuru', hqCity: 'Tumakuru', taluks: ['Tumakuru', 'Chikkanayakanahalli', 'Gubbi', 'Koratagere', 'Kunigal', 'Madhugiri', 'Pavagada', 'Sira', 'Tiptur', 'Turuvekere'], lat: 13.3379, lng: 77.1173, region: 'Bengaluru' },
  { id: 27, name: 'Udupi', hqCity: 'Udupi', taluks: ['Udupi', 'Brahmavar', 'Byndoor', 'Hebri', 'Kapu', 'Karkala', 'Kundapura'], lat: 13.3409, lng: 74.7421, region: 'Coastal & Malnad' },
  { id: 28, name: 'Uttara Kannada', hqCity: 'Karwar', taluks: ['Karwar', 'Ankola', 'Bhatkal', 'Haliyal', 'Honnavar', 'Kumta', 'Sirsi', 'Yellapur'], lat: 14.8136, lng: 74.1297, region: 'Belagavi' },
  { id: 29, name: 'Vijayapura', hqCity: 'Vijayapura', taluks: ['Vijayapura', 'Basavana Bagewadi', 'Indi', 'Muddebihal', 'Sindagi'], lat: 16.8302, lng: 75.7100, region: 'Belagavi' },
  { id: 30, name: 'Vijayanagara', hqCity: 'Hosapete', taluks: ['Hosapete', 'Hadagali', 'Hagaribommanahalli', 'Harapanahalli', 'Kudligi'], lat: 15.2689, lng: 76.3909, region: 'Kalaburagi' },
  { id: 31, name: 'Yadgir', hqCity: 'Yadgir', taluks: ['Yadgir', 'Shahapur', 'Shorapur', 'Gurmitkal'], lat: 16.7702, lng: 77.1376, region: 'Kalaburagi' },
];

export const KARNATAKA_DISTRICT_NAMES: string[] = KARNATAKA_DISTRICTS.map((d) => d.name);

export function getDistrictByName(name?: string | null): KarnatakaDistrict {
  if (!name) return KARNATAKA_DISTRICTS[15]; // Hassan default if unspecified
  const found = KARNATAKA_DISTRICTS.find(
    (d) => d.name.toLowerCase() === name.trim().toLowerCase()
  );
  return found || KARNATAKA_DISTRICTS[15];
}
