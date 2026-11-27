'use strict';
// The store directory: real online stores around the world, as plain data.
// One line per store:  Name | domain | category | countries (ISO codes, WW = ships worldwide) | search
// search: a path with {q} for the store's own search page, S for the standard /search?q={q} (Shopify stores and
// many others), or empty: then Drop searches that store through a web search limited to its site.
// Drop draws no store logos: each store's own favicon is loaded from the store itself, at runtime, and cached.

const CATEGORIES = [
  ['market', 'Marketplaces'], ['dept', 'Department stores'], ['fashion', 'Fashion'], ['shoes', 'Shoes'],
  ['sport', 'Sports and outdoors'], ['beauty', 'Beauty'], ['tech', 'Electronics'], ['home', 'Home and furniture'],
  ['diy', 'DIY and garden'], ['grocery', 'Grocery'], ['kids', 'Kids and toys'], ['books', 'Books and media'],
  ['games', 'Games'], ['pets', 'Pets'], ['health', 'Health and pharmacy'], ['jewelry', 'Jewelry and watches'],
  ['luxury', 'Luxury'], ['office', 'Office and crafts'], ['auto', 'Auto and bike'], ['indie', 'Independent brands'],
];
const COUNTRIES = {
  WW: 'Worldwide', US: 'United States', CA: 'Canada', MX: 'Mexico', BR: 'Brazil', AR: 'Argentina', CL: 'Chile', CO: 'Colombia',
  GB: 'United Kingdom', IE: 'Ireland', DE: 'Germany', FR: 'France', ES: 'Spain', IT: 'Italy', NL: 'Netherlands', BE: 'Belgium',
  AT: 'Austria', CH: 'Switzerland', SE: 'Sweden', NO: 'Norway', DK: 'Denmark', FI: 'Finland', PL: 'Poland', CZ: 'Czechia',
  PT: 'Portugal', GR: 'Greece', TR: 'Turkey', RO: 'Romania', AE: 'United Arab Emirates', SA: 'Saudi Arabia', EG: 'Egypt',
  IL: 'Israel', IN: 'India', PK: 'Pakistan', BD: 'Bangladesh', CN: 'China', JP: 'Japan', KR: 'South Korea', TW: 'Taiwan',
  HK: 'Hong Kong', SG: 'Singapore', MY: 'Malaysia', ID: 'Indonesia', TH: 'Thailand', VN: 'Vietnam', PH: 'Philippines',
  AU: 'Australia', NZ: 'New Zealand', ZA: 'South Africa', NG: 'Nigeria', KE: 'Kenya', MA: 'Morocco',
};

const DATA = `
Amazon|amazon.com|market|US,WW|/s?k={q}
Amazon UK|amazon.co.uk|market|GB|/s?k={q}
Amazon Germany|amazon.de|market|DE,AT|/s?k={q}
Amazon France|amazon.fr|market|FR,BE|/s?k={q}
Amazon Italy|amazon.it|market|IT|/s?k={q}
Amazon Spain|amazon.es|market|ES|/s?k={q}
Amazon Canada|amazon.ca|market|CA|/s?k={q}
Amazon Japan|amazon.co.jp|market|JP|/s?k={q}
Amazon India|amazon.in|market|IN|/s?k={q}
Amazon Australia|amazon.com.au|market|AU|/s?k={q}
Amazon Mexico|amazon.com.mx|market|MX|/s?k={q}
Amazon Brazil|amazon.com.br|market|BR|/s?k={q}
Amazon Netherlands|amazon.nl|market|NL|/s?k={q}
Amazon Sweden|amazon.se|market|SE|/s?k={q}
Amazon Poland|amazon.pl|market|PL|/s?k={q}
Amazon Turkey|amazon.com.tr|market|TR|/s?k={q}
Amazon UAE|amazon.ae|market|AE|/s?k={q}
Amazon Saudi Arabia|amazon.sa|market|SA|/s?k={q}
Amazon Egypt|amazon.eg|market|EG|/s?k={q}
Amazon Singapore|amazon.sg|market|SG|/s?k={q}
eBay|ebay.com|market|US,WW|/sch/i.html?_nkw={q}
eBay UK|ebay.co.uk|market|GB|/sch/i.html?_nkw={q}
eBay Germany|ebay.de|market|DE|/sch/i.html?_nkw={q}
eBay Australia|ebay.com.au|market|AU|/sch/i.html?_nkw={q}
eBay Canada|ebay.ca|market|CA|/sch/i.html?_nkw={q}
eBay France|ebay.fr|market|FR|/sch/i.html?_nkw={q}
eBay Italy|ebay.it|market|IT|/sch/i.html?_nkw={q}
Etsy|etsy.com|market|WW|/search?q={q}
AliExpress|aliexpress.com|market|WW|/w/wholesale-{q}.html
Temu|temu.com|market|WW|/search_result.html?search_key={q}
Alibaba|alibaba.com|market|WW|/trade/search?SearchText={q}
Walmart|walmart.com|market|US|/search?q={q}
Walmart Canada|walmart.ca|market|CA|/search?q={q}
Walmart Mexico|walmart.com.mx|market|MX|
Mercado Libre Argentina|mercadolibre.com.ar|market|AR|
Mercado Libre Mexico|mercadolibre.com.mx|market|MX|
Mercado Livre Brazil|mercadolivre.com.br|market|BR|
Mercado Libre Chile|mercadolibre.cl|market|CL|
Mercado Libre Colombia|mercadolibre.com.co|market|CO|
Rakuten|rakuten.co.jp|market|JP|
Rakuten France|fr.shopping.rakuten.com|market|FR|
Flipkart|flipkart.com|market|IN|/search?q={q}
Meesho|meesho.com|market|IN|
Myntra|myntra.com|fashion|IN|
Nykaa|nykaa.com|beauty|IN|
Snapdeal|snapdeal.com|market|IN|/search?keyword={q}
Tata CLiQ|tatacliq.com|dept|IN|
Ajio|ajio.com|fashion|IN|
JioMart|jiomart.com|grocery|IN|
BigBasket|bigbasket.com|grocery|IN|
Croma|croma.com|tech|IN|
Reliance Digital|reliancedigital.in|tech|IN|
Daraz Pakistan|daraz.pk|market|PK|
Daraz Bangladesh|daraz.com.bd|market|BD|
Shopee Singapore|shopee.sg|market|SG|/search?keyword={q}
Shopee Malaysia|shopee.com.my|market|MY|/search?keyword={q}
Shopee Indonesia|shopee.co.id|market|ID|/search?keyword={q}
Shopee Thailand|shopee.co.th|market|TH|/search?keyword={q}
Shopee Vietnam|shopee.vn|market|VN|/search?keyword={q}
Shopee Philippines|shopee.ph|market|PH|/search?keyword={q}
Shopee Taiwan|shopee.tw|market|TW|/search?keyword={q}
Shopee Brazil|shopee.com.br|market|BR|/search?keyword={q}
Lazada Singapore|lazada.sg|market|SG|/catalog/?q={q}
Lazada Malaysia|lazada.com.my|market|MY|/catalog/?q={q}
Lazada Philippines|lazada.com.ph|market|PH|/catalog/?q={q}
Lazada Thailand|lazada.co.th|market|TH|/catalog/?q={q}
Lazada Vietnam|lazada.vn|market|VN|/catalog/?q={q}
Lazada Indonesia|lazada.co.id|market|ID|/catalog/?q={q}
Tokopedia|tokopedia.com|market|ID|/search?q={q}
Blibli|blibli.com|market|ID|
Tiki|tiki.vn|market|VN|
Coupang|coupang.com|market|KR|
Gmarket|gmarket.co.kr|market|KR|
11st|11st.co.kr|market|KR|
Musinsa|musinsa.com|fashion|KR|
Olive Young|global.oliveyoung.com|beauty|KR,WW|
Yahoo Shopping Japan|shopping.yahoo.co.jp|market|JP|
Mercari|jp.mercari.com|market|JP|
Mercari US|mercari.com|market|US|
ZOZOTOWN|zozo.jp|fashion|JP|
Yodobashi|yodobashi.com|tech|JP|
Bic Camera|biccamera.com|tech|JP|
Muji|muji.com|home|JP,WW|
Uniqlo|uniqlo.com|fashion|WW|
Taobao|taobao.com|market|CN|
Tmall|tmall.com|market|CN|
JD.com|jd.com|market|CN|
Pinduoduo|pinduoduo.com|market|CN|
JD Global|joybuy.com|market|WW|
PChome|24h.pchome.com.tw|market|TW|
momo|momoshop.com.tw|market|TW|
HKTVmall|hktvmall.com|market|HK|
Noon|noon.com|market|AE,SA,EG|
Namshi|namshi.com|fashion|AE,SA|
Jarir|jarir.com|tech|SA|
Extra|extra.com|tech|SA|
Sharaf DG|uae.sharafdg.com|tech|AE|
Carrefour UAE|carrefouruae.com|grocery|AE|
Trendyol|trendyol.com|market|TR,WW|
Hepsiburada|hepsiburada.com|market|TR|
n11|n11.com|market|TR|
Jumia Nigeria|jumia.com.ng|market|NG|
Jumia Kenya|jumia.co.ke|market|KE|
Jumia Egypt|jumia.com.eg|market|EG|
Jumia Morocco|jumia.ma|market|MA|
Takealot|takealot.com|market|ZA|
Makro South Africa|makro.co.za|dept|ZA|
Superbalist|superbalist.com|fashion|ZA|
Allegro|allegro.pl|market|PL|/listing?string={q}
Ceneo|ceneo.pl|market|PL|
Empik|empik.com|books|PL|
Bol|bol.com|market|NL,BE|/nl/nl/s/?searchtext={q}
Coolblue|coolblue.nl|tech|NL,BE|
Otto|otto.de|dept|DE|/suche/{q}/
Kaufland|kaufland.de|market|DE|
Cdiscount|cdiscount.com|market|FR|
Fnac|fnac.com|tech|FR|
Darty|darty.com|tech|FR|
Leboncoin|leboncoin.fr|market|FR|
Vinted|vinted.com|fashion|WW|
Zalando|zalando.com|fashion|DE,FR,IT,ES,NL,BE,AT,CH,PL,SE,DK,FI,NO,IE,CZ|
Zalando Germany|zalando.de|fashion|DE|
Zalando UK|zalando.co.uk|fashion|GB|
About You|aboutyou.com|fashion|DE,AT,NL,BE,PL,CZ|
El Corte Ingles|elcorteingles.es|dept|ES|
PcComponentes|pccomponentes.com|tech|ES|
Wallapop|es.wallapop.com|market|ES|
Unieuro|unieuro.it|tech|IT|
ePRICE|eprice.it|tech|IT|
Galaxus|galaxus.ch|market|CH,DE,AT|
Digitec|digitec.ch|tech|CH|
CDON|cdon.se|market|SE,NO,DK,FI|
Elgiganten|elgiganten.se|tech|SE|
Komplett|komplett.no|tech|NO,SE,DK|
Verkkokauppa|verkkokauppa.com|tech|FI|
Alza|alza.cz|tech|CZ|
eMAG|emag.ro|market|RO|
Skroutz|skroutz.gr|market|GR|
Worten|worten.pt|tech|PT|
Target|target.com|dept|US|/s?searchTerm={q}
Costco|costco.com|dept|US|/CatalogSearch?keyword={q}
Costco Canada|costco.ca|dept|CA|/CatalogSearch?keyword={q}
Costco UK|costco.co.uk|dept|GB|
Sam's Club|samsclub.com|dept|US|/s/{q}
BJ's|bjs.com|dept|US|
Kohl's|kohls.com|dept|US|/search.jsp?search={q}
Macy's|macys.com|dept|US|/shop/featured/{q}
Nordstrom|nordstrom.com|dept|US,CA|/sr?keyword={q}
Nordstrom Rack|nordstromrack.com|dept|US|/sr?keyword={q}
Bloomingdale's|bloomingdales.com|dept|US|/shop/featured/{q}
Saks Fifth Avenue|saksfifthavenue.com|luxury|US|
Neiman Marcus|neimanmarcus.com|luxury|US|
JCPenney|jcpenney.com|dept|US|/s/{q}
Dillard's|dillards.com|dept|US|
Belk|belk.com|dept|US|
TJ Maxx|tjmaxx.tjx.com|dept|US|
Marshalls|marshalls.com|dept|US|
Ross|rossstores.com|dept|US|
Burlington|burlington.com|dept|US|
QVC|qvc.com|dept|US|
HSN|hsn.com|dept|US|
Kmart Australia|kmart.com.au|dept|AU|
Target Australia|target.com.au|dept|AU|
Big W|bigw.com.au|dept|AU|
Myer|myer.com.au|dept|AU|
David Jones|davidjones.com|dept|AU|
The Warehouse|thewarehouse.co.nz|dept|NZ|
Hudson's Bay|thebay.com|dept|CA|
Canadian Tire|canadiantire.ca|dept|CA|
Simons|simons.ca|fashion|CA|
Liverpool|liverpool.com.mx|dept|MX|
Falabella|falabella.com|dept|CL,CO|
Ripley|simple.ripley.cl|dept|CL|
Magazine Luiza|magazineluiza.com.br|dept|BR|
Americanas|americanas.com.br|dept|BR|
Casas Bahia|casasbahia.com.br|dept|BR|
Argos|argos.co.uk|dept|GB|/search/{q}/
John Lewis|johnlewis.com|dept|GB|/search?search-term={q}
Marks and Spencer|marksandspencer.com|dept|GB,WW|
Selfridges|selfridges.com|luxury|GB,WW|
Harrods|harrods.com|luxury|GB,WW|
Harvey Nichols|harveynichols.com|luxury|GB|
Next|next.co.uk|fashion|GB,WW|
Debenhams|debenhams.com|dept|GB|
Very|very.co.uk|dept|GB|
Littlewoods|littlewoods.com|dept|GB|
TK Maxx|tkmaxx.com|dept|GB,IE|
Brown Thomas|brownthomas.com|luxury|IE|
Dunnes Stores|dunnesstores.com|dept|IE|
Galeries Lafayette|galerieslafayette.com|luxury|FR|
Printemps|printemps.com|luxury|FR|
KaDeWe|kadewe.de|luxury|DE|
Breuninger|breuninger.com|luxury|DE,AT,CH|
Manor|manor.ch|dept|CH|
Rinascente|rinascente.it|luxury|IT|
de Bijenkorf|debijenkorf.nl|dept|NL|
Lotte On|lotteon.com|dept|KR|
Takashimaya|takashimaya.co.jp|dept|JP|
Isetan|isetan.mistore.jp|dept|JP|
Best Buy|bestbuy.com|tech|US|/site/searchpage.jsp?st={q}
Best Buy Canada|bestbuy.ca|tech|CA|/en-ca/search?search={q}
Newegg|newegg.com|tech|US,CA|/p/pl?d={q}
B and H Photo|bhphotovideo.com|tech|US,WW|/c/search?q={q}
Adorama|adorama.com|tech|US|
Micro Center|microcenter.com|tech|US|/search/search_results.aspx?Ntt={q}
Apple|apple.com|tech|WW|
Samsung|samsung.com|tech|WW|
Google Store|store.google.com|tech|WW|
Microsoft Store|microsoft.com|tech|WW|
Dell|dell.com|tech|WW|
HP|hp.com|tech|WW|
Lenovo|lenovo.com|tech|WW|
Asus|asus.com|tech|WW|
Logitech|logitech.com|tech|WW|
Sony|electronics.sony.com|tech|US|
Bose|bose.com|tech|WW|
Sonos|sonos.com|tech|WW|
Anker|anker.com|tech|WW|S
Nothing|nothing.tech|tech|WW|S
OnePlus|oneplus.com|tech|WW|
Xiaomi|mi.com|tech|WW|
Framework|frame.work|tech|US,CA,GB,DE,FR,NL,AU|
Raspberry Pi|raspberrypi.com|tech|WW|
Adafruit|adafruit.com|tech|US,WW|
SparkFun|sparkfun.com|tech|US,WW|
Crutchfield|crutchfield.com|tech|US|
Monoprice|monoprice.com|tech|US|
Currys|currys.co.uk|tech|GB|/search?q={q}
AO|ao.com|tech|GB|
Scan|scan.co.uk|tech|GB|
Overclockers UK|overclockers.co.uk|tech|GB|
Box|box.co.uk|tech|GB|
MediaMarkt|mediamarkt.de|tech|DE|
Saturn|saturn.de|tech|DE|
Cyberport|cyberport.de|tech|DE|
Notebooksbilliger|notebooksbilliger.de|tech|DE|
JB Hi-Fi|jbhifi.com.au|tech|AU|
Harvey Norman|harveynorman.com.au|tech|AU|
The Good Guys|thegoodguys.com.au|tech|AU|
Officeworks|officeworks.com.au|office|AU|
Noel Leeming|noelleeming.co.nz|tech|NZ|
PB Tech|pbtech.co.nz|tech|NZ|
Memory Express|memoryexpress.com|tech|CA|
Canada Computers|canadacomputers.com|tech|CA|
Visions Electronics|visions.ca|tech|CA|
Challenger|challenger.sg|tech|SG|
Courts|courts.com.sg|tech|SG|
Back Market|backmarket.com|tech|WW|
Swappa|swappa.com|tech|US|
IKEA|ikea.com|home|WW|
Wayfair|wayfair.com|home|US,CA,GB,DE|/keyword.php?keyword={q}
Home Depot|homedepot.com|diy|US|/s/{q}
Lowe's|lowes.com|diy|US|/search?searchTerm={q}
Menards|menards.com|diy|US|
Ace Hardware|acehardware.com|diy|US|
Harbor Freight|harborfreight.com|diy|US|
Tractor Supply|tractorsupply.com|diy|US|
Home Depot Canada|homedepot.ca|diy|CA|
Rona|rona.ca|diy|CA|
B and Q|diy.com|diy|GB|
Screwfix|screwfix.com|diy|GB|
Toolstation|toolstation.com|diy|GB|
Wickes|wickes.co.uk|diy|GB|
Homebase|homebase.co.uk|diy|GB|
OBI|obi.de|diy|DE,AT|
Hornbach|hornbach.de|diy|DE|
Bauhaus|bauhaus.info|diy|DE|
Leroy Merlin|leroymerlin.fr|diy|FR|
Castorama|castorama.fr|diy|FR|
Bunnings|bunnings.com.au|diy|AU,NZ|
Mitre 10|mitre10.co.nz|diy|NZ|
Crate and Barrel|crateandbarrel.com|home|US,CA|
CB2|cb2.com|home|US|
West Elm|westelm.com|home|US,WW|
Pottery Barn|potterybarn.com|home|US|
Williams Sonoma|williams-sonoma.com|home|US|
Restoration Hardware|rh.com|home|US|
Article|article.com|home|US,CA|
Burrow|burrow.com|home|US|
Floyd|floydhome.com|home|US|S
Joybird|joybird.com|home|US|
Arhaus|arhaus.com|home|US|
Ashley|ashleyfurniture.com|home|US|
La-Z-Boy|la-z-boy.com|home|US|
Room and Board|roomandboard.com|home|US|
Design Within Reach|dwr.com|home|US|
Target Home|target.com/c/home|home|US|
HomeGoods|homegoods.com|home|US|
Bed Bath and Beyond|bedbathandbeyond.com|home|US|
Kirkland's|kirklands.com|home|US|
At Home|athome.com|home|US|
World Market|worldmarket.com|home|US|
Anthropologie|anthropologie.com|home|US,GB,WW|
Made|made.com|home|GB|
Dunelm|dunelm.com|home|GB|
The White Company|thewhitecompany.com|home|GB,US|
Habitat|habitat.co.uk|home|GB|
Oak Furnitureland|oakfurnitureland.co.uk|home|GB|
Loaf|loaf.com|home|GB|
Westwing|westwing.de|home|DE,FR,IT,ES,NL,PL|
Home24|home24.de|home|DE,AT,FR,NL,CH|
Maisons du Monde|maisonsdumonde.com|home|FR,ES,IT,DE,BE|
Zara Home|zarahome.com|home|WW|
H and M Home|hm.com/home|home|WW|
Temple and Webster|templeandwebster.com.au|home|AU|
Adairs|adairs.com.au|home|AU|
Structube|structube.com|home|CA|
Nitori|nitori-net.jp|home|JP|
Brooklinen|brooklinen.com|home|US|S
Parachute|parachutehome.com|home|US|S
Casper|casper.com|home|US,CA|
Purple|purple.com|home|US|
Tuft and Needle|tuftandneedle.com|home|US|
Saatva|saatva.com|home|US|
Emma|emma-sleep.com|home|WW|
Ruggable|ruggable.com|home|US,CA,GB,AU|S
Our Place|fromourplace.com|home|US,CA,GB,AU|S
Caraway|carawayhome.com|home|US,CA|S
HexClad|hexclad.com|home|US,CA,GB,AU|S
Le Creuset|lecreuset.com|home|US|
Dyson|dyson.com|home|WW|
iRobot|irobot.com|home|WW|
Philips|philips.com|home|WW|
SharkNinja|sharkninja.com|home|US|
Breville|breville.com|home|WW|
Nespresso|nespresso.com|home|WW|
Zara|zara.com|fashion|WW|
H and M|hm.com|fashion|WW|
Mango|shop.mango.com|fashion|WW|
Bershka|bershka.com|fashion|WW|
Pull and Bear|pullandbear.com|fashion|WW|
Stradivarius|stradivarius.com|fashion|WW|
Massimo Dutti|massimodutti.com|fashion|WW|
COS|cos.com|fashion|WW|
Arket|arket.com|fashion|WW|
& Other Stories|stories.com|fashion|WW|
Weekday|weekday.com|fashion|WW|
Monki|monki.com|fashion|WW|
Primark|primark.com|fashion|GB,IE,ES,DE,FR,US|
ASOS|asos.com|fashion|WW|/search/?q={q}
Boohoo|boohoo.com|fashion|WW|
PrettyLittleThing|prettylittlething.com|fashion|WW|
Missguided|missguided.com|fashion|GB|
Nasty Gal|nastygal.com|fashion|WW|
SHEIN|shein.com|fashion|WW|/pdsearch/{q}/
Fashion Nova|fashionnova.com|fashion|WW|S
Princess Polly|us.princesspolly.com|fashion|WW|S
Revolve|revolve.com|fashion|WW|
Free People|freepeople.com|fashion|WW|
Urban Outfitters|urbanoutfitters.com|fashion|WW|
Gap|gap.com|fashion|US,CA|/browse/search.do?searchText={q}
Old Navy|oldnavy.gap.com|fashion|US,CA|/browse/search.do?searchText={q}
Banana Republic|bananarepublic.gap.com|fashion|US,CA|/browse/search.do?searchText={q}
Abercrombie and Fitch|abercrombie.com|fashion|WW|
Hollister|hollisterco.com|fashion|WW|
American Eagle|ae.com|fashion|US,CA,WW|
J.Crew|jcrew.com|fashion|US,WW|
Madewell|madewell.com|fashion|US|
Everlane|everlane.com|fashion|US,CA,WW|
Levi's|levi.com|fashion|WW|
Ralph Lauren|ralphlauren.com|fashion|WW|
Tommy Hilfiger|tommy.com|fashion|WW|
Calvin Klein|calvinklein.us|fashion|US|
Lacoste|lacoste.com|fashion|WW|
Express|express.com|fashion|US|
Forever 21|forever21.com|fashion|US|
Aritzia|aritzia.com|fashion|CA,US|
Lululemon|shop.lululemon.com|sport|US,CA,WW|
Athleta|athleta.gap.com|sport|US|
Alo Yoga|aloyoga.com|sport|WW|S
Vuori|vuoriclothing.com|sport|US,WW|S
Gymshark|gymshark.com|sport|WW|S
Outdoor Voices|outdoorvoices.com|sport|US|S
Skims|skims.com|fashion|WW|S
Savage X Fenty|savagex.com|fashion|US,GB,DE,FR|
Victoria's Secret|victoriassecret.com|fashion|WW|
Aerie|ae.com/aerie|fashion|US|
Spanx|spanx.com|fashion|US|
Patagonia|patagonia.com|sport|WW|
The North Face|thenorthface.com|sport|WW|
Arc'teryx|arcteryx.com|sport|WW|
Columbia|columbia.com|sport|WW|
Canada Goose|canadagoose.com|luxury|WW|
Superdry|superdry.com|fashion|WW|
River Island|riverisland.com|fashion|GB,WW|
Topshop|topshop.com|fashion|WW|
New Look|newlook.com|fashion|GB|
JD Sports|jdsports.co.uk|sport|GB,WW|
Sports Direct|sportsdirect.com|sport|GB,WW|
Frasers|frasers.com|dept|GB|
FatFace|fatface.com|fashion|GB|
Joules|joules.com|fashion|GB|
Boden|boden.com|fashion|GB,US,DE|
Seasalt Cornwall|seasaltcornwall.com|fashion|GB|
AllSaints|allsaints.com|fashion|WW|
Ted Baker|tedbaker.com|fashion|WW|
Reiss|reiss.com|fashion|WW|
Whistles|whistles.com|fashion|GB|
Jigsaw|jigsaw-online.com|fashion|GB|
Hobbs|hobbs.com|fashion|GB|
Sezane|sezane.com|fashion|WW|
Maje|maje.com|fashion|WW|
Sandro|sandro-paris.com|fashion|WW|
The Kooples|thekooples.com|fashion|WW|
Kiabi|kiabi.com|fashion|FR,ES,IT,BE|
C and A|c-and-a.com|fashion|DE,FR,NL,BE,ES,AT,CH,PL|
s.Oliver|soliver.com|fashion|DE,AT,CH|
Esprit|esprit.com|fashion|WW|
Marc O'Polo|marc-o-polo.com|fashion|DE,WW|
Hugo Boss|hugoboss.com|fashion|WW|
Desigual|desigual.com|fashion|WW|
Benetton|benetton.com|fashion|WW|
Calzedonia|calzedonia.com|fashion|WW|
Intimissimi|intimissimi.com|fashion|WW|
Tezenis|tezenis.com|fashion|WW|
Na-kd|na-kd.com|fashion|WW|
Lindex|lindex.com|fashion|SE,NO,FI|
KappAhl|kappahl.com|fashion|SE,NO,FI|
Reserved|reserved.com|fashion|PL,CZ,RO,DE|
LPP Sinsay|sinsay.com|fashion|PL,CZ,RO|
LC Waikiki|lcwaikiki.com|fashion|TR,WW|
Koton|koton.com|fashion|TR|
Defacto|defacto.com|fashion|TR,WW|
Max Fashion|maxfashion.com|fashion|AE,SA,IN|
Centrepoint|centrepointstores.com|dept|AE,SA|
Ounass|ounass.ae|luxury|AE,SA|
Level Shoes|levelshoes.com|shoes|AE|
Witchery|witchery.com.au|fashion|AU|
Country Road|countryroad.com.au|fashion|AU|
Cotton On|cottonon.com|fashion|AU,NZ,WW|
Glassons|glassons.com|fashion|NZ,AU|
The Iconic|theiconic.com.au|fashion|AU|
Showpo|showpo.com|fashion|AU,WW|S
Hello Molly|hellomolly.com|fashion|AU,WW|S
Universal Store|universalstore.com|fashion|AU|
Mr Price|mrp.com|fashion|ZA|
Woolworths South Africa|woolworths.co.za|dept|ZA|
Dafiti|dafiti.com.br|fashion|BR|
Renner|lojasrenner.com.br|fashion|BR|
Riachuelo|riachuelo.com.br|fashion|BR|
Coppel|coppel.com|dept|MX|
Farfetch|farfetch.com|luxury|WW|
Net-a-Porter|net-a-porter.com|luxury|WW|
Mr Porter|mrporter.com|luxury|WW|
Mytheresa|mytheresa.com|luxury|WW|
SSENSE|ssense.com|luxury|WW|
MatchesFashion|matchesfashion.com|luxury|WW|
Luisaviaroma|luisaviaroma.com|luxury|WW|
The RealReal|therealreal.com|luxury|US|
Vestiaire Collective|vestiairecollective.com|luxury|WW|
Gucci|gucci.com|luxury|WW|
Louis Vuitton|louisvuitton.com|luxury|WW|
Prada|prada.com|luxury|WW|
Burberry|burberry.com|luxury|WW|
Balenciaga|balenciaga.com|luxury|WW|
Saint Laurent|ysl.com|luxury|WW|
Bottega Veneta|bottegaveneta.com|luxury|WW|
Moncler|moncler.com|luxury|WW|
Dior|dior.com|luxury|WW|
Hermes|hermes.com|luxury|WW|
Coach|coach.com|luxury|WW|
Michael Kors|michaelkors.com|luxury|WW|
Kate Spade|katespade.com|fashion|WW|
Tory Burch|toryburch.com|luxury|WW|
Longchamp|longchamp.com|luxury|WW|
Nike|nike.com|shoes|WW|/w?q={q}
Adidas|adidas.com|shoes|WW|
Puma|puma.com|shoes|WW|
New Balance|newbalance.com|shoes|WW|
Asics|asics.com|shoes|WW|
Reebok|reebok.com|shoes|WW|
Vans|vans.com|shoes|WW|
Converse|converse.com|shoes|WW|
Skechers|skechers.com|shoes|WW|
On|on.com|shoes|WW|
Hoka|hoka.com|shoes|WW|
Brooks|brooksrunning.com|shoes|WW|
Saucony|saucony.com|shoes|WW|
Salomon|salomon.com|shoes|WW|
Dr. Martens|drmartens.com|shoes|WW|
Birkenstock|birkenstock.com|shoes|WW|
Crocs|crocs.com|shoes|WW|
UGG|ugg.com|shoes|WW|
Timberland|timberland.com|shoes|WW|
Clarks|clarks.com|shoes|WW|
Allbirds|allbirds.com|shoes|US,CA,GB,AU,WW|S
Rothy's|rothys.com|shoes|US,CA,GB,AU|S
Veja|veja-store.com|shoes|WW|
Zappos|zappos.com|shoes|US|/search?term={q}
DSW|dsw.com|shoes|US|
Foot Locker|footlocker.com|shoes|US,WW|
Finish Line|finishline.com|shoes|US|
Famous Footwear|famousfootwear.com|shoes|US|
Journeys|journeys.com|shoes|US|
StockX|stockx.com|shoes|WW|/search?s={q}
GOAT|goat.com|shoes|WW|
Kith|kith.com|shoes|US,WW|S
End Clothing|endclothing.com|fashion|WW|
Size?|size.co.uk|shoes|GB|
Schuh|schuh.co.uk|shoes|GB|
Office Shoes|office.co.uk|shoes|GB|
Deichmann|deichmann.com|shoes|DE,AT,CH,WW|
Snipes|snipes.com|shoes|DE,WW|
Footasylum|footasylum.com|shoes|GB|
Platypus|platypusshoes.com.au|shoes|AU|
REI|rei.com|sport|US|/search?q={q}
Dick's Sporting Goods|dickssportinggoods.com|sport|US|
Academy Sports|academy.com|sport|US|
Bass Pro Shops|basspro.com|sport|US|
Cabela's|cabelas.com|sport|US|
Backcountry|backcountry.com|sport|US|
Moosejaw|moosejaw.com|sport|US|
Decathlon|decathlon.com|sport|WW|
Sport Chek|sportchek.ca|sport|CA|
MEC|mec.ca|sport|CA|
Intersport|intersport.com|sport|WW|
Go Outdoors|gooutdoors.co.uk|sport|GB|
Cotswold Outdoor|cotswoldoutdoor.com|sport|GB|
Bergfreunde|bergfreunde.de|sport|DE,WW|
Bergzeit|bergzeit.de|sport|DE,AT|
Rebel|rebelsport.com.au|sport|AU|
Anaconda|anacondastores.com|sport|AU|
Kathmandu|kathmandu.com.au|sport|AU,NZ|
Wiggle|wiggle.com|auto|WW|
Chain Reaction Cycles|chainreactioncycles.com|auto|WW|
Rapha|rapha.cc|sport|WW|
Peloton|onepeloton.com|sport|US,CA,GB,DE,AU|
Rogue Fitness|roguefitness.com|sport|US,WW|
YETI|yeti.com|sport|US,WW|
Stanley|stanley1913.com|home|WW|S
Hydro Flask|hydroflask.com|sport|WW|
Osprey|osprey.com|sport|WW|
Fjallraven|fjallraven.com|sport|WW|
Sephora|sephora.com|beauty|US,CA|/search?keyword={q}
Sephora UK|sephora.co.uk|beauty|GB|
Sephora France|sephora.fr|beauty|FR|
Ulta Beauty|ulta.com|beauty|US|
Boots|boots.com|health|GB|
Superdrug|superdrug.com|health|GB|
LookFantastic|lookfantastic.com|beauty|WW|
Cult Beauty|cultbeauty.co.uk|beauty|WW|
Space NK|spacenk.com|beauty|GB,US|
Beauty Bay|beautybay.com|beauty|WW|
Feelunique|feelunique.com|beauty|GB|
Douglas|douglas.de|beauty|DE,AT,NL,PL,IT|
Notino|notino.com|beauty|WW|
Flaconi|flaconi.de|beauty|DE,AT|
Nocibe|nocibe.fr|beauty|FR|
Mecca|mecca.com|beauty|AU,NZ|
Adore Beauty|adorebeauty.com.au|beauty|AU|
Priceline Pharmacy|priceline.com.au|health|AU|
Shoppers Drug Mart|shoppersdrugmart.ca|health|CA|
YesStyle|yesstyle.com|beauty|WW|
Stylevana|stylevana.com|beauty|WW|
Glossier|glossier.com|beauty|US,CA,GB,FR|S
Fenty Beauty|fentybeauty.com|beauty|WW|
Rare Beauty|rarebeauty.com|beauty|US,CA,GB|
Kylie Cosmetics|kyliecosmetics.com|beauty|WW|S
ColourPop|colourpop.com|beauty|WW|S
Rhode|rhodeskin.com|beauty|US,CA,GB|S
The Ordinary|theordinary.com|beauty|WW|
Charlotte Tilbury|charlottetilbury.com|beauty|WW|
MAC Cosmetics|maccosmetics.com|beauty|WW|
Clinique|clinique.com|beauty|WW|
Estee Lauder|esteelauder.com|beauty|WW|
Lush|lush.com|beauty|WW|
The Body Shop|thebodyshop.com|beauty|WW|
Bath and Body Works|bathandbodyworks.com|beauty|US,CA|
L'Occitane|loccitane.com|beauty|WW|
Kiehl's|kiehls.com|beauty|WW|
Drunk Elephant|drunkelephant.com|beauty|WW|
Dermstore|dermstore.com|beauty|US|
Native|nativecos.com|beauty|US|S
Manscaped|manscaped.com|beauty|WW|S
Harry's|harrys.com|beauty|US,GB|
Dollar Shave Club|dollarshaveclub.com|beauty|US|
Function of Beauty|functionofbeauty.com|beauty|US|
Olaplex|olaplex.com|beauty|WW|
CVS|cvs.com|health|US|
Walgreens|walgreens.com|health|US|
Rite Aid|riteaid.com|health|US|
iHerb|iherb.com|health|WW|/search?kw={q}
Vitacost|vitacost.com|health|US|
GNC|gnc.com|health|US|
Holland and Barrett|hollandandbarrett.com|health|GB|
Myprotein|myprotein.com|health|WW|
Huel|huel.com|health|WW|S
Chemist Warehouse|chemistwarehouse.com.au|health|AU|
DocMorris|docmorris.de|health|DE|
Shop Apotheke|shop-apotheke.com|health|DE,AT|
dm|dm.de|health|DE,AT|
Rossmann|rossmann.de|health|DE|
Watsons|watsons.com.sg|health|SG,MY,HK,TH|
Guardian|guardian.com.sg|health|SG,MY|
Apollo Pharmacy|apollopharmacy.in|health|IN|
Tata 1mg|1mg.com|health|IN|
Warby Parker|warbyparker.com|health|US,CA|
Zenni|zennioptical.com|health|WW|
1-800 Contacts|1800contacts.com|health|US|
Instacart|instacart.com|grocery|US,CA|
Whole Foods|wholefoodsmarket.com|grocery|US|
Kroger|kroger.com|grocery|US|
Safeway|safeway.com|grocery|US|
Albertsons|albertsons.com|grocery|US|
Publix|publix.com|grocery|US|
H-E-B|heb.com|grocery|US|
Wegmans|wegmans.com|grocery|US|
Trader Joe's|traderjoes.com|grocery|US|
Thrive Market|thrivemarket.com|grocery|US|
Weee|sayweee.com|grocery|US|
Loblaws|loblaws.ca|grocery|CA|
Sobeys|sobeys.com|grocery|CA|
Tesco|tesco.com|grocery|GB,IE|
Sainsbury's|sainsburys.co.uk|grocery|GB|
Asda|asda.com|grocery|GB|
Morrisons|groceries.morrisons.com|grocery|GB|
Waitrose|waitrose.com|grocery|GB|
Ocado|ocado.com|grocery|GB|
Iceland|iceland.co.uk|grocery|GB|
Aldi|aldi.com|grocery|WW|
Lidl|lidl.com|grocery|WW|
Rewe|shop.rewe.de|grocery|DE|
Edeka|edeka.de|grocery|DE|
Carrefour|carrefour.fr|grocery|FR|
Auchan|auchan.fr|grocery|FR|
Leclerc|e.leclerc|grocery|FR|
Albert Heijn|ah.nl|grocery|NL|
Jumbo|jumbo.com|grocery|NL|
Mercadona|mercadona.es|grocery|ES|
Esselunga|esselunga.it|grocery|IT|
Coop|coop.ch|grocery|CH|
Migros|migros.ch|grocery|CH|
ICA|ica.se|grocery|SE|
Woolworths|woolworths.com.au|grocery|AU|
Coles|coles.com.au|grocery|AU|
Countdown|woolworths.co.nz|grocery|NZ|
Countdown New World|newworld.co.nz|grocery|NZ|
FairPrice|fairprice.com.sg|grocery|SG|
RedMart|redmart.lazada.sg|grocery|SG|
Aeon|aeon.com|grocery|JP,MY|
Checkers|checkers.co.za|grocery|ZA|
Pick n Pay|pnp.co.za|grocery|ZA|
Swiggy Instamart|swiggy.com/instamart|grocery|IN|
Blinkit|blinkit.com|grocery|IN|
Lulu Hypermarket|luluhypermarket.com|grocery|AE,SA|
Panda|panda.com.sa|grocery|SA|
Death Wish Coffee|deathwishcoffee.com|grocery|US|S
Blue Bottle|bluebottlecoffee.com|grocery|US,JP|
Graze|graze.com|grocery|GB|
Toys R Us|toysrus.com|kids|US,CA,WW|
Smyths Toys|smythstoys.com|kids|GB,IE,DE|
The Entertainer|thetoyshop.com|kids|GB|
Hamleys|hamleys.com|kids|GB,WW|
LEGO|lego.com|kids|WW|
Mattel|shop.mattel.com|kids|US|
Build-A-Bear|buildabear.com|kids|US,GB|
Carter's|carters.com|kids|US,CA|
The Children's Place|childrensplace.com|kids|US,CA|
Gymboree|gymboree.com|kids|US|
Primary|primary.com|kids|US|S
Hanna Andersson|hannaandersson.com|kids|US|
Mothercare|mothercare.com|kids|WW|
JoJo Maman Bebe|jojomamanbebe.com|kids|GB,US|
Mamas and Papas|mamasandpapas.com|kids|GB|
Buy Buy Baby|buybuybaby.com|kids|US|
Babylist|babylist.com|kids|US|
Pottery Barn Kids|potterybarnkids.com|kids|US|
Vertbaudet|vertbaudet.fr|kids|FR|
Jako-o|jako-o.com|kids|DE|
Mytoys|mytoys.de|kids|DE|
Toyworld|toyworld.com.au|kids|AU|
Mr Toys|mrtoys.com.au|kids|AU|
FirstCry|firstcry.com|kids|IN,AE,SA|
Mumzworld|mumzworld.com|kids|AE,SA|
Barnes and Noble|barnesandnoble.com|books|US|/s/{q}
Bookshop|bookshop.org|books|US,GB|/search?keywords={q}
Books-A-Million|booksamillion.com|books|US|
Powell's|powells.com|books|US|
Half Price Books|hpb.com|books|US|
ThriftBooks|thriftbooks.com|books|US|
AbeBooks|abebooks.com|books|WW|
Waterstones|waterstones.com|books|GB|
WHSmith|whsmith.co.uk|books|GB|
Blackwell's|blackwells.co.uk|books|WW|
Foyles|foyles.co.uk|books|GB|
World of Books|wob.com|books|WW|
Thalia|thalia.de|books|DE,AT|
Hugendubel|hugendubel.de|books|DE|
Decitre|decitre.fr|books|FR|
Casa del Libro|casadellibro.com|books|ES|
Indigo|indigo.ca|books|CA|
Booktopia|booktopia.com.au|books|AU|
Dymocks|dymocks.com.au|books|AU|
Kinokuniya|kinokuniya.com|books|JP,SG,WW|
Kobo|kobo.com|books|WW|
Audible|audible.com|books|WW|
Discogs|discogs.com|books|WW|
HMV|hmv.com|books|GB|
Amoeba Music|amoeba.com|books|US|
Rough Trade|roughtrade.com|books|GB,US|
Criterion|criterion.com|books|US|
Steam|store.steampowered.com|games|WW|/search/?term={q}
GOG|gog.com|games|WW|
Epic Games Store|store.epicgames.com|games|WW|
Humble Bundle|humblebundle.com|games|WW|
Nintendo|nintendo.com|games|WW|
PlayStation Store|store.playstation.com|games|WW|
Xbox|xbox.com|games|WW|
GameStop|gamestop.com|games|US,CA|/search/?q={q}
GAME|game.co.uk|games|GB|
CeX|uk.webuy.com|games|GB,WW|
Fanatical|fanatical.com|games|WW|
Green Man Gaming|greenmangaming.com|games|WW|
EB Games|ebgames.com.au|games|AU,NZ|
Play-Asia|play-asia.com|games|WW|
Limited Run Games|limitedrungames.com|games|WW|S
Razer|razer.com|games|WW|
Corsair|corsair.com|games|WW|
SteelSeries|steelseries.com|games|WW|
Secretlab|secretlab.co|games|WW|
Elgato|elgato.com|games|WW|
Chewy|chewy.com|pets|US|/s?query={q}
Petco|petco.com|pets|US|
PetSmart|petsmart.com|pets|US|
Pets at Home|petsathome.com|pets|GB|
Zooplus|zooplus.com|pets|DE,FR,IT,ES,NL,PL,GB,WW|
Fressnapf|fressnapf.de|pets|DE,AT|
Petbarn|petbarn.com.au|pets|AU|
PetSmart Canada|petsmart.ca|pets|CA|
Pet Valu|petvalu.ca|pets|CA|
BarkBox|barkbox.com|pets|US|
Wild One|wildone.com|pets|US|S
Tiffany|tiffany.com|jewelry|WW|
Cartier|cartier.com|jewelry|WW|
Pandora|pandora.net|jewelry|WW|
Swarovski|swarovski.com|jewelry|WW|
Mejuri|mejuri.com|jewelry|WW|
Kay Jewelers|kay.com|jewelry|US|
Zales|zales.com|jewelry|US|
Blue Nile|bluenile.com|jewelry|WW|
Brilliant Earth|brilliantearth.com|jewelry|WW|
Monica Vinader|monicavinader.com|jewelry|WW|
Missoma|missoma.com|jewelry|WW|
Astrid and Miyu|astridandmiyu.com|jewelry|GB,WW|
Pura Vida|puravidabracelets.com|jewelry|US,WW|S
Ana Luisa|analuisa.com|jewelry|US,WW|S
Daniel Wellington|danielwellington.com|jewelry|WW|
Fossil|fossil.com|jewelry|WW|
MVMT|mvmt.com|jewelry|WW|S
Casio|casio.com|jewelry|WW|
Seiko|seikowatches.com|jewelry|WW|
Swatch|swatch.com|jewelry|WW|
Chrono24|chrono24.com|jewelry|WW|
Watches of Switzerland|watchesofswitzerland.com|jewelry|GB,US|
Goldsmiths|goldsmiths.co.uk|jewelry|GB|
H. Samuel|hsamuel.co.uk|jewelry|GB|
Christ|christ.de|jewelry|DE|
Michael Hill|michaelhill.com.au|jewelry|AU,NZ,CA|
Tanishq|tanishq.co.in|jewelry|IN|
CaratLane|caratlane.com|jewelry|IN|
Chow Tai Fook|chowtaifook.com|jewelry|HK,CN|
Staples|staples.com|office|US|
Office Depot|officedepot.com|office|US|
Staples Canada|staples.ca|office|CA|
Viking|viking-direct.co.uk|office|GB|
Ryman|ryman.co.uk|office|GB|
Paperchase|paperchase.com|office|GB|
Moleskine|moleskine.com|office|WW|
Leuchtturm1917|leuchtturm1917.com|office|WW|
Muji Stationery|muji.us|office|US|
JetPens|jetpens.com|office|US,WW|
Goulet Pens|gouletpens.com|office|US|
Michaels|michaels.com|office|US,CA|
Joann|joann.com|office|US|
Hobby Lobby|hobbylobby.com|office|US|
Blick Art Materials|dickblick.com|office|US|
Hobbycraft|hobbycraft.co.uk|office|GB|
Cass Art|cassart.co.uk|office|GB|
Spotlight|spotlightstores.com|office|AU,NZ|
Lincraft|lincraft.com.au|office|AU|
Cricut|cricut.com|office|WW|
Etsy Craft Supplies|etsy.com/c/craft-supplies-and-tools|office|WW|
AutoZone|autozone.com|auto|US|
Advance Auto Parts|advanceautoparts.com|auto|US|
O'Reilly Auto Parts|oreillyauto.com|auto|US|
RockAuto|rockauto.com|auto|US,WW|
NAPA|napaonline.com|auto|US|
Tire Rack|tirerack.com|auto|US|
Halfords|halfords.com|auto|GB|
Euro Car Parts|eurocarparts.com|auto|GB|
ATU|atu.de|auto|DE,AT|
Autodoc|autodoc.co.uk|auto|WW|
Supercheap Auto|supercheapauto.com.au|auto|AU,NZ|
Repco|repco.com.au|auto|AU,NZ|
Canadian Tire Auto|canadiantire.ca/en/automotive.html|auto|CA|
Revzilla|revzilla.com|auto|US|
Competitive Cyclist|competitivecyclist.com|auto|US|
Trek|trekbikes.com|auto|WW|
Specialized|specialized.com|auto|WW|
Canyon|canyon.com|auto|WW|
Brompton|brompton.com|auto|WW|
VanMoof|vanmoof.com|auto|WW|
Rad Power Bikes|radpowerbikes.com|auto|US,CA,WW|
Bike24|bike24.com|auto|DE,WW|
Bike Discount|bike-discount.de|auto|DE,WW|
Evans Cycles|evanscycles.com|auto|GB|
Sweetwater|sweetwater.com|tech|US|/store/search.php?s={q}
Guitar Center|guitarcenter.com|tech|US|
Thomann|thomann.de|tech|WW|
Gear4music|gear4music.com|tech|WW|
Reverb|reverb.com|tech|WW|/marketplace?query={q}
Musician's Friend|musiciansfriend.com|tech|US|
Long and McQuade|long-mcquade.com|tech|CA|
Fender|fender.com|tech|WW|
Bombas|bombas.com|indie|US,CA|S
Tentree|tentree.com|indie|WW|S
Taylor Stitch|taylorstitch.com|indie|US|S
Chubbies|chubbiesshorts.com|indie|US|S
Ridge|ridge.com|indie|WW|S
Away|awaytravel.com|indie|US,CA,GB|
Bellroy|bellroy.com|indie|WW|S
Peak Design|peakdesign.com|indie|WW|S
Nomad|nomadgoods.com|indie|WW|S
Native Union|nativeunion.com|indie|WW|S
Casetify|casetify.com|indie|WW|
Dbrand|dbrand.com|indie|WW|
Grovemade|grovemade.com|indie|US,WW|S
Allmodern|allmodern.com|home|US|
Quince|quince.com|indie|US|
Cuyana|cuyana.com|indie|US|S
Bearaby|bearaby.com|indie|US,GB,DE|S
Brooklyn Tea|brooklyntea.com|indie|US|
Mud Wtr|mudwtr.com|indie|US|S
Liquid Death|liquiddeath.com|indie|US|S
Olipop|drinkolipop.com|indie|US|S
Graza|graza.co|indie|US|S
Fishwife|eatfishwife.com|indie|US|S
Brightland|brightland.co|indie|US|S
Omsom|omsom.com|indie|US|S
Haus Labs|hauslabs.com|beauty|US,CA,GB|
Summer Fridays|summerfridays.com|beauty|US,WW|S
Tower 28|tower28beauty.com|beauty|US|S
Merit|meritbeauty.com|beauty|US|S
Kosas|kosas.com|beauty|US|S
Ilia|iliabeauty.com|beauty|US|S
Supergoop|supergoop.com|beauty|US|S
Byredo|byredo.com|beauty|WW|
Le Labo|lelabofragrances.com|beauty|WW|
Diptyque|diptyqueparis.com|beauty|WW|
Aesop|aesop.com|beauty|WW|
Jo Malone|jomalone.com|beauty|WW|
Grailed|grailed.com|fashion|WW|
Depop|depop.com|fashion|WW|
Poshmark|poshmark.com|fashion|US,CA|
ThredUp|thredup.com|fashion|US|
Facebook Marketplace|facebook.com/marketplace|market|WW|
OfferUp|offerup.com|market|US|
Craigslist|craigslist.org|market|US,WW|
Gumtree|gumtree.com|market|GB|
Kijiji|kijiji.ca|market|CA|
Marktplaats|marktplaats.nl|market|NL|
Kleinanzeigen|kleinanzeigen.de|market|DE|
Willhaben|willhaben.at|market|AT|
Subito|subito.it|market|IT|
OLX|olx.com|market|WW|
Avito|avito.ru|market|WW|
Wish|wish.com|market|WW|
Joom|joom.com|market|WW|
DHgate|dhgate.com|market|WW|
Banggood|banggood.com|tech|WW|
Newchic|newchic.com|fashion|WW|
Zaful|zaful.com|fashion|WW|
Romwe|romwe.com|fashion|WW|
Cider|shopcider.com|fashion|WW|
Halara|thehalara.com|sport|WW|
Overstock|overstock.com|home|US|
Woot|woot.com|tech|US|
Slickdeals|slickdeals.net|market|US|
Groupon|groupon.com|market|US,WW|
Ollie's|ollies.us|dept|US|
Five Below|fivebelow.com|dept|US|
Dollar General|dollargeneral.com|dept|US|
Dollar Tree|dollartree.com|dept|US|
Big Lots|biglots.com|dept|US|
Meijer|meijer.com|dept|US|
Fred Meyer|fredmeyer.com|dept|US|
Hammacher Schlemmer|hammacher.com|dept|US|
Uncommon Goods|uncommongoods.com|indie|US|
Not On The High Street|notonthehighstreet.com|indie|GB|
Firebox|firebox.com|indie|GB,WW|
Menkind|menkind.co.uk|indie|GB|
Oliver Bonas|oliverbonas.com|home|GB|
Typo|cottonon.com/typo|office|AU,NZ|
Kikki.K|kikki-k.com|office|AU|
`;

function build() {
  const out = [];
  for (const line of DATA.split('\n')) {
    const s = line.trim(); if (!s) continue;
    const [name, domain, cat, countries, search] = s.split('|').map(x => (x || '').trim());
    out.push({ name, domain, cat, countries: countries ? countries.split(',') : ['WW'], search: search === 'S' ? '/search?q={q}' : search || '' });
  }
  return out;
}
const STORES = build();
const CAT_IDS = new Set(CATEGORIES.map(c => c[0]));

// the host part of a directory domain ("etsy.com/c/craft" -> "etsy.com")
const hostOf = (d) => String(d || '').split('/')[0].toLowerCase();
// where to open a store: its own home page
const homeURL = (s) => {
  const host = hostOf(s.domain), rest = String(s.domain).slice(host.length);
  const p = host.split('.'), bare = p.length === 2 || (p.length === 3 && /^(co|com|org|net|ne|or)$/.test(p[1]) && p[2].length === 2);
  return 'https://' + (bare ? 'www.' : '') + host + (rest || '/');
};
// the store's own search results for q, or a web search limited to that store
function searchURL(s, q, engine = 'web') {
  const enc = encodeURIComponent(String(q || '').trim());
  if (s.search) {
    const host = homeURL({ domain: hostOf(s.domain) }).replace(/\/$/, '');
    return host + s.search.replace('{q}', s.search.includes('wholesale-') || s.search.includes('/pdsearch/') ? enc.replace(/%20/g, '-') : enc);
  }
  return webSearchURL(`site:${s.domain} ${q}`, engine);
}
const ENGINES = {
  google: { name: 'Google Shopping', url: 'https://www.google.com/search?tbm=shop&q={q}', web: 'https://www.google.com/search?q={q}' },
  bing: { name: 'Bing Shopping', url: 'https://www.bing.com/shop?q={q}', web: 'https://www.bing.com/search?q={q}' },
  duck: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q={q}&ia=shopping', web: 'https://duckduckgo.com/?q={q}' },
};
function webSearchURL(q, engine = 'google') { const e = ENGINES[engine] || ENGINES.google; return e.web.replace('{q}', encodeURIComponent(q)); }
function productSearchURL(q, engine = 'google') { const e = ENGINES[engine] || ENGINES.google; return e.url.replace('{q}', encodeURIComponent(q)); }

// "nike.com", "https://www.zara.com/us/", "shop at uniqlo dot com" -> a URL to open (null when it is not a site)
function anyStoreURL(input) {
  let s = String(input || '').trim();
  if (!s || /\s/.test(s.replace(/^https?:\/\//i, '').split('/')[0])) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!/^https?:$/.test(u.protocol)) return null;
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(u.hostname) && u.hostname !== 'localhost' && !/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname)) return null;
    return u.href;
  } catch { return null; }
}
function findByHost(host) {
  host = String(host || '').toLowerCase().replace(/^www\./, '');
  return STORES.find(s => hostOf(s.domain) === host && !s.domain.includes('/')) || STORES.find(s => host.endsWith('.' + hostOf(s.domain))) || null;
}
// directory search: name and domain, best first
function find(q, { cat = '', country = '' } = {}) {
  const t = String(q || '').toLowerCase().replace(/[^a-z0-9 .]/g, '').trim();
  let list = STORES;
  if (cat) list = list.filter(s => s.cat === cat);
  if (country) list = list.filter(s => s.countries.includes(country) || s.countries.includes('WW'));
  if (!t) return list;
  const score = (s) => {
    const n = s.name.toLowerCase().replace(/[^a-z0-9 .]/g, ''), d = s.domain.toLowerCase();
    if (n === t || hostOf(d).split('.')[0] === t) return 0;
    if (n.startsWith(t) || d.startsWith(t)) return 1;
    if (n.split(' ').some(w => w.startsWith(t))) return 2;
    if (n.includes(t) || d.includes(t)) return 3;
    return 9;
  };
  return list.map(s => [score(s), s]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).map(x => x[1]);
}

module.exports = { STORES, CATEGORIES, COUNTRIES, CAT_IDS, ENGINES, hostOf, homeURL, searchURL, webSearchURL, productSearchURL, anyStoreURL, findByHost, find };
