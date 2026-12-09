export type SiteCategoryId =
  | 'turkiye-haber'
  | 'bilgi-egitim'
  | 'video-sosyal'
  | 'yazilim-yz'
  | 'alisveris-araclar'
  | 'arama-kuresel';

export interface SiteCatalogEntry {
  title: string;
  url: string;
  category: SiteCategoryId;
  summary: string;
}

export const SITE_CATEGORIES: { id: SiteCategoryId; label: string }[] = [
  { id: 'turkiye-haber', label: 'Türkiye, Haber & Resmi' },
  { id: 'bilgi-egitim', label: 'Bilgi, Sözlük & Eğitim' },
  { id: 'video-sosyal', label: 'Video, Sosyal & Kültür' },
  { id: 'yazilim-yz', label: 'Yazılım & Yapay Zeka' },
  { id: 'alisveris-araclar', label: 'Alışveriş, Ekonomi & Araçlar' },
  { id: 'arama-kuresel', label: 'Arama & Küresel Ağ' },
];

export const SITE_CATALOG: SiteCatalogEntry[] = [
  // Türkiye, Haber & Resmi
  { title: 'e-Devlet Kapısı', url: 'https://www.turkiye.gov.tr', category: 'turkiye-haber', summary: 'Resmi kamu hizmetleri ve dijital devlet kapısı' },
  { title: 'Resmî Gazete', url: 'https://www.resmigazete.gov.tr', category: 'turkiye-haber', summary: 'T.C. Cumhurbaşkanlığı Resmî Gazete günlük yayınları' },
  { title: 'Anadolu Ajansı', url: 'https://www.aa.com.tr/tr', category: 'turkiye-haber', summary: 'Türkiye ve dünyadan güncel ajans haberleri' },
  { title: 'TRT Haber', url: 'https://www.trthaber.com', category: 'turkiye-haber', summary: 'Son dakika haberleri, ekonomi ve gündem' },
  { title: 'BBC Türkçe', url: 'https://www.bbc.com/turkce', category: 'turkiye-haber', summary: 'Uluslararası haberler, analizler ve dosyalar' },
  { title: 'Euronews Türkçe', url: 'https://tr.euronews.com', category: 'turkiye-haber', summary: 'Avrupa ve dünyadan Türkçe haber akışı' },
  { title: 'NTV Haber', url: 'https://www.ntv.com.tr', category: 'turkiye-haber', summary: 'Güncel haber, spor, teknoloji ve kültür' },
  { title: 'TÜBİTAK', url: 'https://www.tubitak.gov.tr', category: 'turkiye-haber', summary: 'Türkiye Bilimsel ve Teknolojik Araştırma Kurumu' },

  // Bilgi, Sözlük & Eğitim
  { title: 'Vikipedi Türkçe', url: 'https://tr.wikipedia.org/wiki/T%C3%BCrkiye', category: 'bilgi-egitim', summary: 'Özgür Türkçe ansiklopedi ve bilgi bankası' },
  { title: 'Wikipedia (EN)', url: 'https://en.wikipedia.org/wiki/Web_browser', category: 'bilgi-egitim', summary: 'Küresel özgür ansiklopedi arşivi' },
  { title: 'TDK Sözlük', url: 'https://sozluk.gov.tr', category: 'bilgi-egitim', summary: 'Türk Dil Kurumu Güncel Türkçe Sözlük' },
  { title: 'Evrim Ağacı', url: 'https://evrimagaci.org', category: 'bilgi-egitim', summary: 'Popüler bilim, doğa ve teknoloji makaleleri' },
  { title: 'DergiPark', url: 'https://dergipark.org.tr/tr/', category: 'bilgi-egitim', summary: 'Türkiye akademik dergi ve makale arşivi' },
  { title: 'Khan Academy Türkçe', url: 'https://tr.khanacademy.org', category: 'bilgi-egitim', summary: 'Ücretsiz matematik, fen ve programlama dersleri' },
  { title: 'Internet Archive', url: 'https://archive.org', category: 'bilgi-egitim', summary: 'Dijital kütüphane ve web arşivi' },
  { title: 'MIT OpenCourseWare', url: 'https://ocw.mit.edu', category: 'bilgi-egitim', summary: 'Açık üniversite ders materyalleri' },

  // Video, Sosyal & Kültür
  { title: 'YouTube', url: 'https://www.youtube.com', category: 'video-sosyal', summary: 'Video platformu (Pars yerel oynatıcı ve arama)' },
  { title: 'Reddit', url: 'https://www.reddit.com', category: 'video-sosyal', summary: 'Topluluk tartışmaları ve konu başlıkları' },
  { title: 'Ekşi Sözlük', url: 'https://eksisozluk.com', category: 'video-sosyal', summary: 'Katılımcı sözlük ve gündem yorumları' },
  { title: 'IMDb', url: 'https://www.imdb.com', category: 'video-sosyal', summary: 'Film, dizi ve oyuncu veritabanı' },
  { title: 'Spotify', url: 'https://open.spotify.com', category: 'video-sosyal', summary: 'Müzik, albüm ve podcast akış platformu' },
  { title: 'SoundCloud', url: 'https://soundcloud.com', category: 'video-sosyal', summary: 'Bağımsız ses ve müzik paylaşımları' },
  { title: 'Twitch', url: 'https://www.twitch.tv', category: 'video-sosyal', summary: 'Canlı oyun ve içerik yayınları' },
  { title: 'Instagram', url: 'https://www.instagram.com', category: 'video-sosyal', summary: 'Fotoğraf, kısa video ve içerik ağı' },

  // Yazılım & Yapay Zeka
  { title: 'GitHub', url: 'https://github.com', category: 'yazilim-yz', summary: 'Açık kaynak kod depoları ve geliştirici platformu' },
  { title: 'GitLab', url: 'https://gitlab.com', category: 'yazilim-yz', summary: 'DevSecOps ve Git kod barındırma platformu' },
  { title: 'MDN Web Docs', url: 'https://developer.mozilla.org/en-US/docs/Web/HTML', category: 'yazilim-yz', summary: 'HTML, CSS ve Web standartları belgeleri' },
  { title: 'Stack Overflow', url: 'https://stackoverflow.com', category: 'yazilim-yz', summary: 'Yazılımcı soru-cevap bilgi tabanı' },
  { title: 'Hacker News', url: 'https://news.ycombinator.com', category: 'yazilim-yz', summary: 'Teknoloji, girişim ve yazılım gündemi' },
  { title: 'W3C', url: 'https://www.w3.org', category: 'yazilim-yz', summary: 'World Wide Web Konsorsiyumu standartları' },
  { title: 'Hugging Face', url: 'https://huggingface.co', category: 'yazilim-yz', summary: 'Açık yapay zeka modelleri ve veri kümeleri' },
  { title: 'OpenAI', url: 'https://openai.com', category: 'yazilim-yz', summary: 'Yapay zeka araştırmaları ve platformu' },
  { title: 'npm Registry', url: 'https://www.npmjs.com', category: 'yazilim-yz', summary: 'JavaScript ve TypeScript paket dizini' },
  { title: 'PyPI', url: 'https://pypi.org', category: 'yazilim-yz', summary: 'Python paket dizini' },

  // Alışveriş, Ekonomi & Araçlar
  { title: 'Trendyol', url: 'https://www.trendyol.com', category: 'alisveris-araclar', summary: 'Türkiye çevrimiçi alışveriş platformu' },
  { title: 'Hepsiburada', url: 'https://www.hepsiburada.com', category: 'alisveris-araclar', summary: 'Elektronik ve genel e-ticaret mağazası' },
  { title: 'Amazon', url: 'https://www.amazon.com', category: 'alisveris-araclar', summary: 'Küresel e-ticaret ve bulut ekosistemi' },
  { title: 'Sahibinden', url: 'https://www.sahibinden.com', category: 'alisveris-araclar', summary: 'Emlak, vasıta ve ikinci el ilan platformu' },
  { title: 'Steam', url: 'https://store.steampowered.com', category: 'alisveris-araclar', summary: 'PC oyun mağazası ve topluluğu' },
  { title: 'OpenStreetMap', url: 'https://www.openstreetmap.org', category: 'alisveris-araclar', summary: 'Açık kaynak dünya haritası ve coğrafi veri' },
  { title: 'Hava Durumu (wttr)', url: 'https://wttr.in/Istanbul?lang=tr', category: 'alisveris-araclar', summary: 'Anlık metin/HTML hava durumu raporu' },
  { title: 'TCMB Döviz & Ekonomi', url: 'https://www.tcmb.gov.tr', category: 'alisveris-araclar', summary: 'Türkiye Cumhuriyet Merkez Bankası resmi verileri' },

  // Arama & Küresel Ağ
  { title: 'DuckDuckGo HTML', url: 'https://html.duckduckgo.com/html/', category: 'arama-kuresel', summary: 'JS gerektirmeyen tam web arama geçidi' },
  { title: 'Google', url: 'https://www.google.com', category: 'arama-kuresel', summary: 'Küresel web arama sayfası' },
  { title: 'Bing', url: 'https://www.bing.com', category: 'arama-kuresel', summary: 'Web ve görsel arama motoru' },
  { title: 'Wolfram Alpha', url: 'https://www.wolframalpha.com', category: 'arama-kuresel', summary: 'Hesaplamalı bilgi ve matematik motoru' },
  { title: 'Reuters', url: 'https://www.reuters.com', category: 'arama-kuresel', summary: 'Küresel finans ve dünya haber ajansı' },
  { title: 'Example.com', url: 'https://example.com', category: 'arama-kuresel', summary: 'IANA standart HTML test belgesi' },
];

export const BOOTSTRAP_SEED_URLS: string[] = [
  'https://tr.wikipedia.org/wiki/T%C3%BCrkiye',
  'https://www.tubitak.gov.tr',
  'https://www.aa.com.tr/tr',
  'https://www.bbc.com/turkce',
  'https://evrimagaci.org',
  'https://www.resmigazete.gov.tr',
  'https://www.trthaber.com',
  'https://sozluk.gov.tr',
  'https://developer.mozilla.org/en-US/docs/Web/HTML',
  'https://en.wikipedia.org/wiki/Web_browser',
  'https://github.com',
  'https://news.ycombinator.com',
  'https://www.w3.org',
  'https://archive.org',
  'https://www.youtube.com',
  'https://www.imdb.com',
  'https://huggingface.co',
  'https://www.tcmb.gov.tr',
  'https://www.openstreetmap.org',
  'https://example.com',
];
