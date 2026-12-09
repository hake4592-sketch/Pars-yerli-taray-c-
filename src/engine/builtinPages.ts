export interface BuiltinPage {
  url: string;
  title: string;
  html: string;
}

export const BUILTIN_PAGES: Record<string, BuiltinPage> = {
  'wipstr://ana-sayfa': {
    url: 'wipstr://ana-sayfa',
    title: 'Wipstr — Bağımsız Tarayıcı ve Arama Motoru',
    html: `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <title>Wipstr — Bağımsız Tarayıcı ve Arama Motoru</title>
  <meta name="description" content="Hiçbir dış tarayıcı çekirdeğine veya arama motoruna bağlı olmayan, sıfırdan TypeScript ile geliştirilmiş bağımsız Wipstr HTML5/CSSOM tarayıcı ve BM25 arama motoru.">
  <style>
    body { color: #0f172a; font-size: 16px; line-height: 1.65; }
    .hero-box { background-color: #f8fafc; padding: 24px; border-radius: 10px; border-width: 1px; border-color: #e2e8f0; margin-bottom: 20px; }
    .hero-title { color: #0f172a; font-size: 28px; font-weight: 700; margin-top: 0px; margin-bottom: 10px; }
    .lead { color: #334155; font-size: 16px; margin-bottom: 14px; }
    .section-title { color: #0f172a; font-size: 20px; font-weight: 700; margin-top: 24px; margin-bottom: 10px; }
    .note-box { background-color: #fef2f2; color: #7f1d1d; padding: 14px; border-radius: 8px; border-width: 1px; border-color: #fecaca; margin-top: 14px; margin-bottom: 14px; }
    .link-row a { color: #b91c1c; font-weight: 600; }
  </style>
</head>
<body>
  <main>
    <section class="hero-box">
      <h1 class="hero-title">Wipstr: Sıfırdan Bağımsız Tarayıcı ve Arama Motoru</h1>
      <p class="lead">Şu anda görüntülediğiniz bu sayfa Google, Chromium, Blink veya WebKit kullanılmadan, doğrudan Wipstr çekirdeğinin kendi HTML5 Tokenizer, DOM Ağacı Oluşturucu, CSSOM Özgüllük Çözümleyici ve Kutu Düzeni motoru tarafından işlenip çizilmektedir.</p>
      <p class="link-row">Yerleşik belgeleri inceleyin: <a href="wipstr://turkce-arama">Wipstr Arama Operatörleri</a> · <a href="wipstr://hiz-testi">Hızlı Analiz ve İzleyici Testi</a> · <a href="wipstr://mimari-demo">CSSOM Özgüllük Demosu</a> · <a href="wipstr://gizlilik-standartlari">Gizlilik Standartları</a></p>
    </section>

    <h2 class="section-title">Neden Wipstr Bağımsız Altyapısı?</h2>
    <p>Geleneksel tarayıcılar ve arama servisleri dış merkezlere ve izleyici ağlarına bağımlıdır. Wipstr ise web sayfalarını kendi sunucu katmanı üzerinden çeker, tek geçişli ayrıştırıcı ile milisaniyeler içinde çözümler ve kendi BM25 ters dizininde indeksler.</p>

    <ul>
      <li><strong>Sıfır Dış Motor Bağımlılığı:</strong> Kendi HTML5 karakter tarayıcımız ile ham bayt akışını doğrudan tokenlara ve DOM düğümlerine ayırır.</li>
      <li><strong>Wipstr Arama ve Kökleyici:</strong> Türkçe ek kökleyici, BM25 alan ağırlıklı sıralama, <code>site:</code> ve <code>-hariç</code> operatörleriyle kendi dizininizde arama yapar.</li>
      <li><strong>WipstrBot Örümceği:</strong> Verdiğiniz başlangıç adreslerinden bağlantıları keşfederek canlı interneti doğrudan kendi dizininize kazır.</li>
      <li><strong>İzleyici Yürütmeme Koruması:</strong> Sayfa içindeki reklam ve analitik betikleri tespit edilip raporlanır ancak tarayıcı tarafından çalıştırılmaz.</li>
    </ul>

    <div class="note-box">
      <strong>Canlı İnternet Testi:</strong> Adres çubuğuna istediğiniz herhangi bir internet adresini (örneğin <code>https://tr.wikipedia.org/wiki/T%C3%BCrkiye</code>, <code>https://example.com</code> veya <code>https://www.tubitak.gov.tr</code>) yazıp <em>Analiz Et</em> düğmesine basarak gerçek web sitelerini Wipstr motoruyla açabilir ve otomatik dizinleyebilirsiniz.
    </div>

    <h2 class="section-title">Wipstr Motor Boru Hattı</h2>
    <table>
      <thead>
        <tr>
          <th>Aşama</th>
          <th>Görev</th>
          <th>Çıktı</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1. Yerli Ağ &amp; Önbellek</td>
          <td>SSRF korumalı DNS çözümleme, TLS ve bellek önbelleği</td>
          <td>Ham HTML ve ağ metrikleri</td>
        </tr>
        <tr>
          <td>2. HTML5 Tokenizer</td>
          <td>Karakter karakter etiket, öznitelik ve Türkçe varlık çözümleme</td>
          <td>Token akışı</td>
        </tr>
        <tr>
          <td>3. DOM &amp; CSSOM</td>
          <td>Öğe ağacı inşası, seçici eşleme ve özgüllük hesabı</td>
          <td>Hesaplanmış stil ağacı</td>
        </tr>
        <tr>
          <td>4. Wipstr Arama Dizini</td>
          <td>Türkçe ek kökleyici, ters dizin ve BM25 + atıf sıralaması</td>
          <td>Hızlı arama sonuçları</td>
        </tr>
      </tbody>
    </table>
  </main>
</body>
</html>`,
  },
  'wipstr://turkce-arama': {
    url: 'wipstr://turkce-arama',
    title: 'Wipstr Arama Motoru — Türkçe Kökleyici ve Operatörler',
    html: `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <title>Wipstr Arama Motoru — Türkçe Kökleyici ve Operatörler</title>
  <meta name="description" content="Wipstr arama motorunun Türkçe ek kökleyici, BM25 sıralama, site filtresi, tam ifade ve hariç tutma operatörleri rehberi.">
  <style>
    .card { background-color: #f8fafc; padding: 18px; border-width: 1px; border-color: #cbd5e1; border-radius: 8px; margin-bottom: 16px; }
    h1 { color: #0f172a; font-size: 26px; }
  </style>
</head>
<body>
  <article>
    <h1>Wipstr Arama Motoru Nasıl Çalışır?</h1>
    <div class="card">
      <p>Wipstr hiçbir dış arama motorundan sonuç çekmez. WipstrBot örümceğinin taradığı veya tarayıcıda ziyaret ettiğiniz tüm sayfalar Wipstr Ters Dizin (Inverted Index) yapısına kaydedilir.</p>
    </div>
    <h2>Desteklenen Arama Operatörleri</h2>
    <ul>
      <li><code>site:alanadi.com</code> — Yalnızca belirtilen alan adındaki dizinli sayfaları getirir.</li>
      <li><code>"tam ifade"</code> — Çift tırnak içindeki sözcük öbeğini birebir içeren belgelere öncelik verir.</li>
      <li><code>-kelime</code> — Başına eksi konulan terimi içeren sayfaları arama sonuçlarından çıkarır.</li>
    </ul>
    <h2>Türkçe Ek Kökleyici ve Yazım Düzeltme</h2>
    <p>Wipstr, Türkçe çekim eklerini (<code>-ler</code>, <code>-lar</code>, <code>-deki</code>, <code>-lik</code> vb.) ve Türkçe karakterleri (<code>ç, ğ, ı, ö, ş, ü</code>) otomatik olarak normalleştirir. Ayrıca hatalı yazımlarda dizindeki en yakın terimi Levenshtein mesafesi ile önerir.</p>
    <p><a href="wipstr://ana-sayfa">Wipstr Ana Sayfaya Dön</a></p>
  </article>
</body>
</html>`,
  },
  'wipstr://hiz-testi': {
    url: 'wipstr://hiz-testi',
    title: 'Wipstr Hızlı Analiz ve İzleyici Engelleme Test Belgesi',
    html: `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <title>Wipstr Hızlı Analiz ve İzleyici Engelleme Test Belgesi</title>
  <meta name="description" content="Wipstr Motoru hızlı içerik çıkarımı, bağlantı sınıflandırması ve gizli takip betiği tespit testi.">
  <script src="https://www.googletagmanager.com/gtag/js?id=G-TEST123"></script>
  <script src="https://connect.facebook.net/en_US/fbevents.js"></script>
  <style>
    .box { background-color: #f1f5f9; padding: 18px; border-radius: 8px; margin-bottom: 16px; }
    h1 { color: #0f172a; font-size: 26px; }
    .warn { color: #b91c1c; font-weight: 600; }
  </style>
</head>
<body>
  <article>
    <h1>İzleyici Tespiti ve Hızlı Yapısal Analiz Testi</h1>
    <div class="box">
      <p>Bu test belgesi başlık bölümünde iki adet harici takip betiği referansı barındırır. Wipstr Motoru bu betikleri kaynak kodda tanıyıp sağ paneldeki gizlilik raporunda listeler, ancak hiçbir harici JavaScript dosyasını indirmez veya çalıştırmaz.</p>
    </div>
    <h2>İç ve Dış Bağlantı Örnekleri</h2>
    <p>Motorumuz bağlantıları otomatik olarak iç (internal) ve dış (external) şeklinde sınıflandırır. Ayrıca güvenli olmayan <code>javascript:</code> protokollerini etkisizleştirir.</p>
    <ul>
      <li><a href="wipstr://ana-sayfa">Wipstr Ana Sayfa (Yerel Belge)</a></li>
      <li><a href="https://example.com">Example.com (Canlı Web Testi)</a></li>
      <li><a href="https://tr.wikipedia.org/wiki/T%C3%BCrkiye">Vikipedi Türkiye Maddesi (Canlı Web Testi)</a></li>
    </ul>
    <p class="warn">Sağ taraftaki inceleme panelinden "Özet &amp; Hız" ve "Bağlantılar" sekmelerini kontrol ederek tespit edilen izleyicileri görebilirsiniz.</p>
  </article>
</body>
</html>`,
  },
  'wipstr://mimari-demo': {
    url: 'wipstr://mimari-demo',
    title: 'Wipstr CSSOM Özgüllük, Değişken ve Flex/Grid Demosu',
    html: `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <title>Wipstr CSSOM Özgüllük, Değişken ve Flex/Grid Demosu</title>
  <meta name="description" content="Wipstr CSSOM motorunun CSS değişkenleri (--var), @media uyumlu sorgular, Flex/Grid düzeni ve seçici özgüllüğünü gösteren örnek belge.">
  <style>
    :root {
      --wipstr-vurgulu: #b91c1c;
      --wipstr-zemin: #f8fafc;
      --wipstr-kenar: #cbd5e1;
      --wipstr-metin: #1e293b;
    }
    .panel { background-color: var(--wipstr-zemin); padding: 20px; border: 1px solid var(--wipstr-kenar); border-radius: 8px; margin-bottom: 16px; }
    #ozel-baslik { color: var(--wipstr-vurgulu); font-size: 24px; }
    h1 { color: #1d4ed8; font-size: 20px; }
    .panel > p { color: var(--wipstr-metin); }
    .grid-kartlar { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 14px; margin-bottom: 14px; }
    .kart { background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; }
    .kart:first-child { border-color: var(--wipstr-vurgulu); }
    .flex-serit { display: flex; gap: 10px; align-items: center; justify-content: space-between; background-color: #f1f5f9; padding: 12px; border-radius: 6px; margin-top: 12px; }
    @media (max-width: 768px) {
      .grid-kartlar { grid-template-columns: 1fr; }
      #ozel-baslik { font-size: 20px; }
    }
    @media (prefers-color-scheme: dark) {
      .panel { background-color: #0f172a; border-color: #334155; }
      .kart { background-color: #1e293b; border-color: #334155; color: #e2e8f0; }
      .flex-serit { background-color: #1e293b; color: #e2e8f0; }
      .panel > p { color: #cbd5e1; }
    }
    :is(blockquote, details) { border-color: #cbd5e1; }
    blockquote { background-color: #f1f5f9; color: #334155; }
  </style>
</head>
<body>
  <section class="panel">
    <h1 id="ozel-baslik">Özgüllük [1,0,0], CSS Değişkenleri ve Grid Motoru</h1>
    <p>Bu sayfa <mark>Wipstr CSSOM v2</mark> motorunun <code>--wipstr-*</code> özel değişkenlerini, <code>:first-child</code> ve <code>:is()</code> seçicilerini, <code>Grid</code> / <code>Flex</code> düzenini ve <code>@media</code> kurallarını canlı olarak uygular. <a href="#sonuc-bolumu">Sayfa sonuna atla (#)</a></p>

    <div class="grid-kartlar">
      <div class="kart">
        <strong>1. Kutu (:first-child)</strong>
        <p>CSS değişkeninden gelen kırmızı kenarlık ve 2 sütunlu ızgara yerleşimi. Tarayıcı üstünden <em>Tablet (768px)</em> veya <em>Mobil (390px)</em> görünümüne geçerseniz tek sütuna düşer.</p>
      </div>
      <div class="kart">
        <strong>2. Kutu (2D Kutu Düzeni)</strong>
        <p><em>Kutu Düzeni</em> sekmesine geçtiğinizde her Grid ve Flex kutusunun hesaplanan <code>x, y, genişlik×yükseklik</code> geometrisini görebilirsiniz. Koyu temada <code>prefers-color-scheme: dark</code> aktifleşir.</p>
      </div>
    </div>

    <div class="flex-serit">
      <span><strong>Flex Yatay Şerit:</strong> <code>display: flex; gap: 10px</code></span>
      <span>Sağ üstten <strong>Sayfada Bul</strong> ile canlı vurgulayın</span>
    </div>

    <details>
      <summary>Özgüllük ve Cascade İzleyicisini Deneyin</summary>
      <p>Başlığa tıklayıp sağdaki <em>CSS &amp; Kutu</em> sekmesine geçerek <code>#ozel-baslik</code> seçicisinin <code>h1</code> kuralını nasıl ezdiğini ve miras alınan <code>--wipstr-*</code> değişkenlerini inceleyebilirsiniz.</p>
    </details>

    <blockquote id="sonuc-bolumu">Çocuk seçici (<code>.panel &gt; p</code>), <code>:is()</code> ve CSS özel özellikleri doğrudan DOM ağacı üzerinde çözümlenir.</blockquote>
    <p><a href="wipstr://ana-sayfa">Ana sayfaya dön</a></p>
  </section>
</body>
</html>`,
  },
  'wipstr://gizlilik-standartlari': {
    url: 'wipstr://gizlilik-standartlari',
    title: 'Wipstr Gizlilik ve Güvenli Ağ Standartları',
    html: `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <title>Wipstr Gizlilik ve Güvenli Ağ Standartları</title>
  <meta name="description" content="Wipstr tarayıcı ve arama motorunun sıfır izleyici yürütme, SSRF koruması ve yerel indeksleme ilkeleri.">
</head>
<body>
  <article>
    <h1>Wipstr Gizlilik ve Ağ Güvenliği İlkeleri</h1>
    <p>Wipstr hem tarama hem de arama aşamasında kullanıcı verilerini üçüncü taraf servislerle paylaşmaz.</p>
    <ul>
      <li><strong>Sıfır Telemetri:</strong> Arama sorguları yalnızca Wipstr sunucusunun kendi yerel ters dizininde işlenir.</li>
      <li><strong>Ağ Sınır Koruması:</strong> WipstrBot ve ağ katmanı yerel ağ veya özel IP bloklarına yapılan yönlendirmeleri DNS çözümleme aşamasında durdurur.</li>
      <li><strong>Güvenli DOM Çizimi:</strong> Sayfalar doğrudan Wipstr'ın kendi güvenli React düğüm eşleyicisi ile çizilir, ham betikler çalıştırılmaz.</li>
    </ul>
    <p><a href="wipstr://ana-sayfa">Wipstr Ana Sayfaya Dön</a></p>
  </article>
</body>
</html>`,
  },
};
