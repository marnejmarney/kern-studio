import type { Lang, ProjectSlug } from './routes';

export interface ProjectContent {
  slug: ProjectSlug;
  index: string;
  name: string;
  category: string;
  tagline: string;
  summary: string;
  cardDesc: string;
  format: string;
  focus: string;
  overview: {
    lead: string;
    body: string[];
  };
  concept: {
    statement: string;
    paragraphs: string[];
    principles: { title: string; text: string }[];
    palette: string[];
    typography: { display: string; body: string; note: string };
  };
  features: { title: string; text: string }[];
  live: { intro: string; bullets: string[] };
  mobileNotes: string[];
  tech: { title: string; items: string[] }[];
  cta: { text: string };
  previewProject: string;
  coverAlt: string;
}

const cs: ProjectContent[] = [
  {
    slug: 'restaurant',
    index: '01',
    name: 'NOIR',
    category: 'Pohostinství / Restaurace',
    tagline: 'Tmavá elegance, soustředěná na chuť.',
    summary:
      'Webová prezentace fine dining restaurace, která přenáší atmosféru večerního stolování do digitálního zážitku — od prvního dojmu až po rezervaci stolu.',
    cardDesc:
      'Restaurace, do které vejdete ještě před rezervací. Živý 3D interiér, menu a výběr vlastního stolu.',
    format: 'Jednostránkový web s rezervačním tokem',
    focus: 'Atmosféra, menu, rezervace',
    overview: {
      lead: 'NOIR je koncept restaurace, kde se hosté nerozhodují podle dlouhého seznamu — rozhodují se podle pocitu. Web měl tento pocit zprostředkovat okamžitě.',
      body: [
        'Návrh staví na trojrozměrném interiéru ve světle svíček, fotografiích jídla a klidné typografii, která nechává vyniknout obsah. Každá sekce má jediný úkol: přiblížit chuť večera ještě předtím, než host překročí práh.',
        'Cesta návštěvníka vede od atmosférického úvodu přes přehledné menu podle chodů až k rezervačnímu formuláři. Vše je navrženo tak, aby působilo klidně a luxusně i na malé obrazovce.',
      ],
    },
    concept: {
      statement: 'Světlo, stín a prázdný prostor.',
      paragraphs: [
        'Vizuální směr vychází z chiaroscura klasické gastronomie. Černá není prázdná — vytváří rámec pro světlé akcenty, jídlo a typografii.',
        'Displayová sazba v křehkém kontrastu s věcným bezserifovým písmem připomíná tištěný degustační lístek. Animace jsou pomalé, plynulé a nikdy nekonkurují obsahu.',
      ],
      principles: [
        { title: 'Chiaroscuro', text: 'Tmavé pozadí a cílené světlo vedou oko k jídlu a k akci.' },
        { title: 'Editoriální sazba', text: 'Velké titulky a štědré okraje vytvářejí dojem tištěného magazínu.' },
        { title: 'Klidný pohyb', text: 'Pomalé přechody a jemné odhalování udržují atmosféru večera.' },
      ],
      palette: ['#050505', '#101010', '#FFFFFF', '#A3A3A3'],
      typography: {
        display: 'Cormorant Garamond',
        body: 'Manrope',
        note: 'Kontrast mezi křehkou serifovou display sazbou a věcným bezserifovým písmem pro text a rozhraní.',
      },
    },
    features: [
      { title: '3D restaurace', text: 'Vymodelovaný interiér se světlem svíček. Host si vybere stůl a hned vidí, odkud se bude dívat.' },
      { title: 'Interaktivní menu', text: 'Chody přepínané v tabech — od předkrmů po dezerty a degustační menu.' },
      { title: 'Rezervační formulář', text: 'Datum, čas, počet hostů a kontakt s okamžitou validací (v demu bez reálné rezervace).' },
      { title: 'Atmosférická galerie', text: 'Mřížka fotografií s lightboxem a ovládáním klávesnicí.' },
      { title: 'Otevírací hodiny', text: 'Přehledný blok s hodinami podle dnů v týdnu.' },
      { title: 'Lokace a kontakt', text: 'Místo konání, telefon a e-mail v jasně strukturovaném přehledu.' },
    ],
    live: {
      intro: 'Koncept je plně proklikatelný v samostatné ukázce. Vyberte si stůl ve 3D, projděte menu a vyplňte rezervaci.',
      bullets: ['3D interiér a výběr stolu', 'Přepínatelné menu podle chodů', 'Galerie s lightboxem', 'Rezervační formulář (ukázkový)'],
    },
    mobileNotes: [
      'Telefon dostane lehčí verzi 3D scény, starší přístroje hotový snímek.',
      'Menu se na mobilu změní v přehledný seznam chodů s cenami.',
      'Rezervační formulář používá velké dotykové plochy a nativní výběry data a času.',
      'Galerie se zobrazí ve dvou sloupcích, lightbox nabízí pohodlné zavření a listování.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — statický výstup', 'Three.js a WebGL', 'Vanilla TypeScript pro interakce'] },
      { title: '3D scéna', items: ['Vlastní model interiéru z Blenderu', 'Světlo předpočítané do textur', 'Kvalita podle výkonu zařízení'] },
      { title: 'Přístupnost a výkon', items: ['Taby a lightbox ovladatelné klávesnicí', 'Respektuje prefers-reduced-motion', '3D se načítá až po zobrazení stránky'] },
    ],
    cta: {
      text: 'Vytvoříme restauraci digitální zážitek, který hosty přivede ke stolu — a připraví je na to, co ochutnají.',
    },
    previewProject: 'new-website',
    coverAlt: 'Vyrenderovaný večerní interiér restaurace NOIR s prostřenými stoly a světlem svíček',
  },
  {
    slug: 'automotive',
    index: '02',
    name: 'VANTA',
    category: 'Automotive / Autoservis',
    tagline: 'Přesnost bez kompromisů.',
    summary:
      'Temný koncept prémiového autoservisu, který staví na světle, lesku karoserie a rychlé cestě k objednání termínu.',
    cardDesc:
      'Temný showroom s vozem, který si otočíte a přelakujete. Služby, ceník a online poptávka termínu.',
    format: 'Jednostránkový web s poptávkou termínu',
    focus: 'Služby, ceník, objednávka termínu',
    overview: {
      lead: 'VANTA je koncept autoservisu, kde se technická preciznost potkává s prémiovým zážitkem. Web měl působit jako temná showroomová místnost — soustředěná na vůz, světlo a detail.',
      body: [
        'Struktura je přímočará: představení služeb, přehledný ceník, galerie detailů a poptávka termínu. Každý blok vede návštěvníka blíž k rozhodnutí, aniž by ho zatěžoval zbytečnými slovy.',
        'Zákazník si může vybrat balíček přímo z ceníku a formulář se předvyplní správnou službou. To celé na jedné stránce, která zůstává rychlá a přehledná i na mobilu.',
      ],
    },
    concept: {
      statement: 'Světlo, které modeluje karoserii.',
      paragraphs: [
        'Vizuální identita čerpá z prostředí nočního studia: téměř černé plochy, ostré bílé linky a 3D model sportovního vozu, jehož hrany kreslí pohyblivá světla.',
        'Typografie je sebevědomá a technická. Velké tučné titulky doplňuje monospace pro čísla, štítky a ceny — jazyk přesnosti, který k autoservisu patří.',
      ],
      principles: [
        { title: 'Temné studio', text: 'Černá a stříbrná vytvářejí dramatický rámec pro lesk karoserie.' },
        { title: 'Technická sazba', text: 'Tučné display titulky a monospace detaily navozují preciznost.' },
        { title: 'Rytmus a rychlost', text: 'Krátké sekce a jasné CTA vedou rychle k objednání termínu.' },
      ],
      palette: ['#050505', '#101010', '#FFFFFF', '#858585'],
      typography: {
        display: 'Inter Tight',
        body: 'Manrope',
        note: 'Dynamický bezserifový display s těsným prokladem, doplněný klidným textovým písmem a technickým monospace.',
      },
    },
    features: [
      { title: '3D sportovní vůz', text: 'Vlastní model, kterým lze otáčet, měnit mu lak a rozsvítit světla.' },
      { title: 'Přehled služeb', text: 'Čtyři oblasti péče představené s ikonou, popisem a krátkým výčtem.' },
      { title: 'Ceník balíčků', text: 'Tři úrovně péče s jasným rozsahem a cenou od. Vybraný balíček se sám vyplní do formuláře.' },
      { title: 'Poptávka termínu', text: 'Formulář s vozem, službou a preferovaným termínem (v demu bez odeslání).' },
      { title: 'Galerie detailů', text: 'Fotografie vozu a interiéru s jemným zoomem a lightboxem.' },
      { title: 'Kontakt a otevírací doba', text: 'Adresa, telefon a hodiny služeb v jednom přehledném bloku.' },
    ],
    live: {
      intro: 'Projděte si živý koncept od úvodní obrazovky po objednání termínu. Vše je propojené a připravené k vyzkoušení.',
      bullets: ['3D vůz, kterým můžete otáčet', 'Výběr laku a světel', 'Ceník propojený s formulářem', 'Poptávka termínu (ukázková)'],
    },
    mobileNotes: [
      '3D vůz přes celou šířku; otáčí se tažením prstu.',
      'Ceník se na mobilu zobrazí pod sebou jako přehledné karty.',
      'Galerie používá horizontální přetahování prstem.',
      'Formulář využívá nativní výběry data a velké dotykové plochy.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — statický výstup', 'Three.js a WebGL', 'Vanilla TypeScript pro interakce'] },
      { title: '3D scéna', items: ['Vlastní model vozu, bez reálné značky', 'Studiová světla počítaná v reálném čase', 'Kvalita podle výkonu zařízení'] },
      { title: 'Přístupnost a výkon', items: ['Klávesnicová obsluha všech prvků', 'Respektuje prefers-reduced-motion', '3D se načítá až po zobrazení stránky'] },
    ],
    cta: {
      text: 'Postavíme váš autoservis na web, který vypadá stejně precizně jako práce, kterou odvádíte v dílně.',
    },
    previewProject: 'new-website',
    coverAlt: 'Vyrenderovaný sportovní vůz konceptu VANTA ve světle studiových panelů',
  },
  {
    slug: 'real-estate',
    index: '03',
    name: 'FORMA',
    category: 'Nemovitosti / Reality',
    tagline: 'Prostor, který přetrvá trendy.',
    summary:
      'Světlý editoriální koncept realitní kanceláře, který staví architekturu do středu pozornosti: s 3D vilou, vyhledáváním, filtry a detailem nemovitosti.',
    cardDesc:
      'Realitní web s 3D vilou, kterou obejdete od rána do noci. Vyhledávání, filtry a detail nemovitosti.',
    format: 'Jednostránkový web s filtrováním a modálním detailem',
    focus: 'Nabídka, vyhledávání, detail nemovitosti',
    overview: {
      lead: 'FORMA je koncept realitní značky pro klienty, kteří hledají klid, soukromí a nadčasovou architekturu. Web místo přehlídky inzerátů nabízí kurátorovanou kolekci nemovitostí.',
      body: [
        'Světlé plátno, vila vymodelovaná ve 3D a editoriální sazba dávají architektuře prostor, který si zaslouží. Každá nemovitost má vlastní kartu s tím nejdůležitějším: místem, cenou a základními parametry.',
        'Vyhledávací lišta a filtr podle typu nemovitosti zúží výběr během okamžiku. Detail nemovitosti se otevře v elegantním modálním okně s galerií, parametry, kontaktem na specialistu a poptávkovým formulářem.',
      ],
    },
    concept: {
      statement: 'Architektura jako editoriální obsah.',
      paragraphs: [
        'Místo agresivního realitního marketingu volí FORMA ticho. Bílá a světle šedá nechávají vyniknout kontrastům betonu, skla a stínu.',
        'Serifová display sazba dodává značce vydavatelský charakter, zatímco bezserifový text a monospace štítky drží rozhraní čitelné a funkční. Navigace je minimální a předvídatelná.',
      ],
      principles: [
        { title: 'Světlé plátno', text: 'Bílá a šedá dávají fotografiím architektury dýchat.' },
        { title: 'Dům jako hlavní obsah', text: 'Vila zabírá celou obrazovku, text ji pouze doplňuje.' },
        { title: 'Klidná navigace', text: 'Méně prvků, jasné filtry a předvídatelné chování.' },
      ],
      palette: ['#FFFFFF', '#D4D4D4', '#101010', '#050505'],
      typography: {
        display: 'Newsreader',
        body: 'Manrope',
        note: 'Editoriální serif pro nadpisy a klidný bezserif pro orientaci, parametry a ovládací prvky.',
      },
    },
    features: [
      { title: '3D vila', text: 'Dům, který si návštěvník obejde a uvidí ho ráno, za soumraku i v noci.' },
      { title: 'Vyhledávání a filtry', text: 'Vyhledávání podle lokality a filtr podle typu nemovitosti v reálném čase.' },
      { title: 'Karty nemovitostí', text: 'Fotografie, lokalita, cena a parametry v přehledné mřížce.' },
      { title: 'Detail nemovitosti', text: 'Modální okno s popisem, parametry a galerií, kterou ovládnete i klávesnicí.' },
      { title: 'Poptávkový formulář', text: 'Zájem o prohlídku přímo v detailu nemovitosti (ukázkový, bez odeslání).' },
      { title: 'Kontakt na specialistu', text: 'Místo pro jméno, roli a kontakt obchodního zástupce.' },
    ],
    live: {
      intro: 'Obejděte vilu, změňte denní dobu a vyzkoušejte vyhledávání i detail nemovitosti. Všechna data jsou ukázková.',
      bullets: ['3D vila ráno, za soumraku i v noci', 'Filtr podle typu a hledání lokality', 'Detail nemovitosti s galerií', 'Poptávka prohlídky (ukázková)'],
    },
    mobileNotes: [
      'Hero s architekturou a vyhledávací lištou přizpůsobenou palci.',
      'Filtry se zobrazí jako horizontálně posuvné chipy.',
      'Karty nemovitostí se na mobilu řadí pod sebe s velkou fotografií.',
      'Detail nemovitosti se otevře přes celou obrazovku jako spodní panel.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — statický výstup', 'Three.js a WebGL', 'Vanilla TypeScript pro filtry a dialog'] },
      { title: '3D scéna', items: ['Vlastní model vily a krajiny z Blenderu', 'Předpočítané světlo pro různé denní doby', 'Kvalita podle výkonu zařízení'] },
      { title: 'Přístupnost a výkon', items: ['Nativní dialog se správou fokusu', 'Klávesnicová obsluha galerie a filtrů', '3D se načítá až po zobrazení stránky'] },
    ],
    cta: {
      text: 'Vytvoříme realitní web, který prodává atmosféru domova ještě před první prohlídkou.',
    },
    previewProject: 'new-website',
    coverAlt: 'Vyrenderovaná moderní vila konceptu FORMA s bazénem ve svahu',
  },
  {
    slug: 'ai-voice',
    index: '04',
    name: 'MD KERN VOICE',
    category: 'AI / Automatizace firmy',
    tagline: 'Váš byznys zvedá telefon. Vždy.',
    summary:
      'Minimalistická prezentace a interaktivní demo rozhraní AI telefonního operátora. Ukazuje, jak by hovor s AI asistentem mohl vypadat — bez tvrzení, že jde o živý systém.',
    cardDesc:
      'AI operátor, kterého vidíte pracovat. 3D telefon reaguje na každý hovor, vedle běží přepis.',
    format: 'Produktová stránka s interaktivní simulací hovoru',
    focus: 'Simulace hovoru, scénáře, vysvětlení schopností',
    overview: {
      lead: 'MD KERN VOICE je koncept rozhraní pro AI telefonního operátora. Cílem bylo udělat neviditelnou technologii srozumitelnou, hmatatelnou a důvěryhodnou.',
      body: [
        'Místo abstraktních tvrzení o umělé inteligenci ukazuje koncept konkrétní situace: rezervaci stolu, objednání servisu a dotaz na nemovitost. Návštěvník si může každý scénář přehrát, pozastavit a sledovat, jak se odvíjí přepis hovoru.',
        'Rozhraní je záměrně minimalistické — tmavá obrazovka s teplým zlatým akcentem, výrazný waveform a jasné stavy hovoru. Vše je označeno jako simulace, aby nevznikl dojem, že je připojen živý AI systém.',
      ],
    },
    concept: {
      statement: 'Rozhraní, které je slyšet.',
      paragraphs: [
        'Zvuk jsme převedli do prostoru: 3D telefon a pole kovových kolíků se hýbou podle toho, kdo právě mluví. Stav hovoru je vždy čitelný na první pohled.',
        'Typografie kombinuje sebevědomý display, klidný text a technický monospace pro časovače, štítky a přepis. Výsledkem je rozhraní, které působí jako produkt, ne jako demo.',
      ],
      principles: [
        { title: 'Monochromatické rozhraní', text: 'Jedna barva, žádný šum. Pozornost patří stavu hovoru.' },
        { title: 'Waveform jako signál', text: 'Animace sděluje, zda asistent poslouchá, mluví nebo čeká.' },
        { title: 'Jasná zpětná vazba', text: 'Každá akce má okamžitý a srozumitelný důsledek.' },
      ],
      palette: ['#FFFFFF', '#D4D4D4', '#101010', '#050505'],
      typography: {
        display: 'Inter Tight',
        body: 'Manrope',
        note: 'Display pro produktové titulky, Manrope pro přepis a JetBrains Mono pro časovače, stavy a štítky.',
      },
    },
    features: [
      { title: 'Simulovaný příchozí hovor', text: 'Stavová karta volajícího s pulzujícím indikátorem a jménem služby.' },
      { title: 'Ovládání přehrávání', text: 'Tlačítka Play, Pause a Replay ovládají průběh ukázkového hovoru.' },
      { title: '3D vizualizace hlasu', text: 'Telefon a zvukový reliéf reagují na volajícího i na odpověď AI.' },
      { title: 'Přepis v reálném čase', text: 'Jednotlivé repliky se odhalují podle časové osy scénáře.' },
      { title: 'Tři obchodní scénáře', text: 'Restaurace, autoservis a nemovitosti s vlastními dialogy a časováním.' },
      { title: 'Vysvětlení schopností', text: 'Srozumitelné body a CTA pro nezávaznou konzultaci.' },
    ],
    live: {
      intro: 'Spusťte simulaci, přepínejte scénáře a sledujte průběh hovoru včetně časové osy a přepisu.',
      bullets: ['3D telefon, který reaguje na hovor', 'Tři ukázkové scénáře', 'Přepis v reálném čase', 'Jasné označení simulace'],
    },
    mobileNotes: [
      'Ovládací panel a přepis se na mobilu řadí pod sebe.',
      'Tlačítka Play a Pause mají dostatečnou dotykovou plochu.',
      'Scénáře se přepínají horizontálními taby.',
      'Waveform zůstává čitelný a nepřetéká mimo obrazovku.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — statický výstup', 'Three.js a WebGL', 'Vanilla TypeScript stavový automat přehrávání'] },
      { title: 'Simulace', items: ['Časová osa dialogu a replik', 'Tři scénáře v datové struktuře', 'Přepínání scénářů bez načítání'] },
      { title: 'Důležité upozornění', items: ['Žádné napojení na telefonní síť', 'Žádný živý AI model ani přehrávané audio', 'Jde o UI simulaci pro ukázku možností'] },
    ],
    cta: {
      text: 'Probereme, jak by AI telefonní operátor mohl fungovat ve vaší firmě — a co by měl umět jako první.',
    },
    previewProject: 'ai-voice',
    coverAlt: 'Vyrenderovaný telefon konceptu MD KERN VOICE se zvednutým sluchátkem nad polem kovových kolíků',
  },
];

const en: ProjectContent[] = [
  {
    slug: 'restaurant',
    index: '01',
    name: 'NOIR',
    category: 'Hospitality / Restaurant',
    tagline: 'Dark elegance, focused on taste.',
    summary:
      'A fine-dining website concept that translates the atmosphere of an evening meal into a digital experience — from first impression to table reservation.',
    cardDesc:
      'A restaurant you can step into before you book. Live 3D interior, menu and a table of your choice.',
    format: 'Single-page site with a reservation flow',
    focus: 'Atmosphere, menu, reservations',
    overview: {
      lead: 'NOIR is a restaurant concept where guests do not decide from a long list — they decide from a feeling. The website had to communicate that feeling immediately.',
      body: [
        'The design is built on a candlelit three-dimensional interior, food photography and calm typography that lets the content breathe. Every section has a single job: to bring the taste of the evening closer before a guest ever walks through the door.',
        'The visitor’s journey runs from an atmospheric opening through a clear menu organised by course to the reservation form. Everything is designed to feel calm and luxurious on a small screen too.',
      ],
    },
    concept: {
      statement: 'Light, shadow and empty space.',
      paragraphs: [
        'The visual direction draws on the chiaroscuro of classic gastronomy. Black is not empty — it frames the light accents, the food and the typography.',
        'A delicate display face set against matter-of-fact sans-serif type recalls a printed tasting menu. Animations are slow, fluid and never compete with the content.',
      ],
      principles: [
        { title: 'Chiaroscuro', text: 'Dark surfaces and targeted light guide the eye to the food and the action.' },
        { title: 'Editorial type', text: 'Large headlines and generous margins create the feel of a printed magazine.' },
        { title: 'Quiet motion', text: 'Slow transitions and gentle reveals preserve the mood of the evening.' },
      ],
      palette: ['#050505', '#101010', '#FFFFFF', '#A3A3A3'],
      typography: {
        display: 'Cormorant Garamond',
        body: 'Manrope',
        note: 'A contrast between a delicate serif display face and a grounded sans-serif for copy and interface elements.',
      },
    },
    features: [
      { title: '3D restaurant', text: 'A modelled interior in candlelight. Guests pick a table and see the view they will have from it.' },
      { title: 'Interactive menu', text: 'Courses switched through tabs — from starters to desserts and the tasting menu.' },
      { title: 'Reservation form', text: 'Date, time, party size and contact details with instant validation (demo only — no real booking).' },
      { title: 'Atmospheric gallery', text: 'A photographic grid with a keyboard-friendly lightbox.' },
      { title: 'Opening hours', text: 'A clear block showing hours day by day.' },
      { title: 'Location and contact', text: 'Venue, phone and email in a clearly structured overview.' },
    ],
    live: {
      intro: 'The concept is fully clickable in a standalone demo. Pick a table in 3D, browse the menu and fill in the reservation.',
      bullets: ['3D interior and table selection', 'Tabbed menu by course', 'Gallery with lightbox', 'Reservation form (demo only)'],
    },
    mobileNotes: [
      'Phones get a lighter 3D scene, older devices a finished still.',
      'The menu becomes a clean course-by-course list with prices.',
      'The reservation form uses large touch targets and native date and time inputs.',
      'The gallery displays in two columns with an easy-to-close lightbox.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — static output', 'Three.js and WebGL', 'Vanilla TypeScript for interactions'] },
      { title: '3D scene', items: ['Our own interior model from Blender', 'Light pre-computed into textures', 'Quality adapts to the device'] },
      { title: 'Accessibility & performance', items: ['Keyboard-operable tabs and lightbox', 'Respects prefers-reduced-motion', '3D loads only after the page is shown'] },
    ],
    cta: {
      text: 'We will turn your restaurant into a digital experience that brings guests to the table — and sets the stage for what they are about to taste.',
    },
    previewProject: 'new-website',
    coverAlt: 'Rendered evening interior of the NOIR restaurant with laid tables and candlelight',
  },
  {
    slug: 'automotive',
    index: '02',
    name: 'VANTA',
    category: 'Automotive / Car Services',
    tagline: 'Precision, without compromise.',
    summary:
      'A dark premium car-service concept built on light, glossy bodywork and a fast route to booking an appointment.',
    cardDesc:
      'A dark showroom with a car you can turn and repaint. Services, pricing and online appointment requests.',
    format: 'Single-page site with an appointment request flow',
    focus: 'Services, pricing, appointment booking',
    overview: {
      lead: 'VANTA is a car-service concept where technical precision meets a premium experience. The website had to feel like a dark showroom — focused on the car, the light and the detail.',
      body: [
        'The structure is direct: services, transparent pricing, a gallery of details and an appointment request. Every block moves the visitor closer to a decision without weighing them down with unnecessary words.',
        'Customers can choose a package straight from the pricing section and the form pre-selects the right service. All on one page that stays fast and clear on mobile.',
      ],
    },
    concept: {
      statement: 'Light that sculpts metal.',
      paragraphs: [
        'The visual identity borrows from a night studio: near-black surfaces, sharp white lines and a 3D sports car whose edges are drawn by moving light.',
        'Typography is confident and technical. Bold display headlines are paired with monospace for numbers, labels and prices — the language of precision that belongs in a car atelier.',
      ],
      principles: [
        { title: 'Dark studio', text: 'Black and silver create a dramatic frame for glossy bodywork.' },
        { title: 'Technical type', text: 'Bold display headlines and monospace details signal precision.' },
        { title: 'Rhythm and speed', text: 'Short sections and clear calls to action lead quickly to booking.' },
      ],
      palette: ['#050505', '#101010', '#FFFFFF', '#858585'],
      typography: {
        display: 'Inter Tight',
        body: 'Manrope',
        note: 'A dynamic sans-serif display with tight tracking, supported by calm body copy and technical monospace.',
      },
    },
    features: [
      { title: '3D sports car', text: 'Our own model. Turn it, change its paint and switch on the lights.' },
      { title: 'Services overview', text: 'Four areas of care, each with an icon, description and short list.' },
      { title: 'Package pricing', text: 'Three levels of care with a clear scope and starting price. The chosen package fills in the form.' },
      { title: 'Appointment request', text: 'A form with vehicle, service and preferred date (demo only — nothing is sent).' },
      { title: 'Detail gallery', text: 'Photos of the car and interior with a subtle zoom and lightbox.' },
      { title: 'Contact and hours', text: 'Address, phone and opening hours in one clear block.' },
    ],
    live: {
      intro: 'Walk through the live concept from the opening screen to the appointment request. Everything is connected and ready to try.',
      bullets: ['A 3D car you can turn', 'Paint colours and lights', 'Pricing linked to the booking form', 'Appointment request (demo only)'],
    },
    mobileNotes: [
      'The 3D car fills the screen; swipe to turn it.',
      'Pricing stacks into clear cards on mobile.',
      'The gallery can be swiped horizontally with a finger.',
      'The form uses native date inputs and large touch targets.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — static output', 'Three.js and WebGL', 'Vanilla TypeScript for interactions'] },
      { title: '3D scene', items: ['Our own car model, no real brand', 'Studio lights calculated in real time', 'Quality adapts to the device'] },
      { title: 'Accessibility & performance', items: ['Every control keyboard accessible', 'Respects prefers-reduced-motion', '3D loads only after the page is shown'] },
    ],
    cta: {
      text: 'We will put your car service online with a website that looks as precise as the work you do in the workshop.',
    },
    previewProject: 'new-website',
    coverAlt: 'Rendered sports car of the VANTA concept lit by studio light panels',
  },
  {
    slug: 'real-estate',
    index: '03',
    name: 'FORMA',
    category: 'Real Estate / Property',
    tagline: 'Spaces that outlast trends.',
    summary:
      'A light editorial real-estate concept that puts architecture first: with a 3D villa, search, filters and a complete property detail view.',
    cardDesc:
      'A real-estate site with a 3D villa you can walk around from morning to night. Search, filters and property detail.',
    format: 'Single-page site with filtering and a modal detail view',
    focus: 'Listings, search, property details',
    overview: {
      lead: 'FORMA is a real-estate concept for clients looking for calm, privacy and timeless architecture. Instead of a wall of classifieds, the website offers a curated collection of properties.',
      body: [
        'A light canvas, a villa modelled in 3D and editorial typography give architecture the room it deserves. Every property has its own card with what matters most: location, price and key parameters.',
        'A search bar and property-type filters narrow the selection in seconds. A property detail opens in an elegant modal with a gallery, specifications, a specialist’s contact details and an inquiry form.',
      ],
    },
    concept: {
      statement: 'Architecture as editorial content.',
      paragraphs: [
        'Instead of aggressive real-estate marketing, FORMA chooses quietness. White and light grey let the contrast of concrete, glass and shadow stand out.',
        'A serif display face gives the brand a publishing character, while sans-serif body copy and monospace labels keep the interface readable and functional. Navigation is minimal and predictable.',
      ],
      principles: [
        { title: 'Light canvas', text: 'White and grey give architectural photography room to breathe.' },
        { title: 'The house comes first', text: 'The villa fills the screen and the text only supports it.' },
        { title: 'Calm navigation', text: 'Fewer elements, clear filters and predictable behaviour.' },
      ],
      palette: ['#FFFFFF', '#D4D4D4', '#101010', '#050505'],
      typography: {
        display: 'Newsreader',
        body: 'Manrope',
        note: 'An editorial serif for headlines and a calm sans-serif for orientation, specifications and controls.',
      },
    },
    features: [
      { title: '3D villa', text: 'A house visitors can walk around and see in the morning, at dusk and at night.' },
      { title: 'Search and filters', text: 'Location search and property-type filtering in real time.' },
      { title: 'Property cards', text: 'Photography, location, price and key parameters in a clean grid.' },
      { title: 'Property detail', text: 'A modal window with description, specifications and a gallery that also works from the keyboard.' },
      { title: 'Inquiry form', text: 'Request a viewing directly inside the property detail (demo only, nothing is sent).' },
      { title: 'Specialist contact', text: 'A dedicated place for the agent’s name, role and contact details.' },
    ],
    live: {
      intro: 'Walk around the villa, change the time of day, then try the search and a property detail. All data is illustrative.',
      bullets: ['3D villa by morning, dusk and night', 'Type filter and location search', 'Property detail with gallery', 'Viewing inquiry (demo only)'],
    },
    mobileNotes: [
      'A hero with architecture and a search bar built for thumbs.',
      'Filters become a horizontally scrollable row of chips.',
      'Property cards stack vertically with a large photograph.',
      'The property detail opens as a full-height bottom sheet.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — static output', 'Three.js and WebGL', 'Vanilla TypeScript for filters and dialog'] },
      { title: '3D scene', items: ['Our own villa and landscape from Blender', 'Pre-computed light for different times of day', 'Quality adapts to the device'] },
      { title: 'Accessibility & performance', items: ['Native dialog with focus management', 'Keyboard control for gallery and filters', '3D loads only after the page is shown'] },
    ],
    cta: {
      text: 'We will create a real-estate website that sells the feeling of home before the first viewing.',
    },
    previewProject: 'new-website',
    coverAlt: 'Rendered modern villa of the FORMA concept with a pool on a slope',
  },
  {
    slug: 'ai-voice',
    index: '04',
    name: 'MD KERN VOICE',
    category: 'AI / Business Automation',
    tagline: 'Your business always picks up.',
    summary:
      'A minimalist presentation and interactive demo interface for an AI telephone operator. It shows what a call with an AI assistant could feel like — without pretending a live system is connected.',
    cardDesc:
      'An AI operator you can watch at work. A 3D phone reacts to every call while the transcript runs beside it.',
    format: 'Product page with an interactive call simulation',
    focus: 'Call simulation, scenarios, capability overview',
    overview: {
      lead: 'MD KERN VOICE is an interface concept for an AI telephone operator. The goal was to make invisible technology tangible, understandable and trustworthy.',
      body: [
        'Instead of abstract claims about artificial intelligence, the concept shows concrete situations: a table reservation, a service booking and a property inquiry. Visitors can play, pause and replay each scenario and watch the transcript unfold.',
        'The interface is deliberately minimal — a dark screen with a warm gold accent, a bold waveform and clear call states. Everything is labelled as a simulation so nobody mistakes it for a connected live AI system.',
      ],
    },
    concept: {
      statement: 'An interface you can hear.',
      paragraphs: [
        'We translated sound into space: a 3D phone and a field of metal pins move with whoever is speaking. The call state is always readable at a glance.',
        'Typography combines a confident display face, calm body copy and technical monospace for timers, labels and the transcript. The result feels like a product, not a demo.',
      ],
      principles: [
        { title: 'Monochrome interface', text: 'One colour, no noise. Attention belongs to the call state.' },
        { title: 'Waveform as signal', text: 'The animation communicates whether the assistant is listening, speaking or waiting.' },
        { title: 'Clear feedback', text: 'Every action has an immediate and understandable consequence.' },
      ],
      palette: ['#FFFFFF', '#D4D4D4', '#101010', '#050505'],
      typography: {
        display: 'Inter Tight',
        body: 'Manrope',
        note: 'Display for product headlines, Manrope for the transcript and JetBrains Mono for timers, states and labels.',
      },
    },
    features: [
      { title: 'Simulated incoming call', text: 'A caller status card with a pulsing indicator and the name of the business.' },
      { title: 'Playback controls', text: 'Play, Pause and Replay buttons control the progress of the example call.' },
      { title: '3D voice visualisation', text: 'The phone and the sound relief react to the caller and to the AI’s answer.' },
      { title: 'Real-time transcript', text: 'Individual lines are revealed according to the scenario timeline.' },
      { title: 'Three business scenarios', text: 'Restaurant, automotive and real estate, each with its own dialogue and timing.' },
      { title: 'Capability overview', text: 'Clear explanatory points and a call to action for an informal consultation.' },
    ],
    live: {
      intro: 'Start the simulation, switch scenarios and follow the call timeline and transcript.',
      bullets: ['A 3D phone that reacts to the call', 'Three example scenarios', 'Real-time transcript', 'The simulation is clearly labelled'],
    },
    mobileNotes: [
      'The control panel and transcript stack vertically on mobile.',
      'Play and Pause buttons have generous touch targets.',
      'Scenarios switch through horizontal tabs.',
      'The waveform stays legible and never overflows the screen.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — static output', 'Three.js and WebGL', 'Vanilla TypeScript playback state machine'] },
      { title: 'Simulation', items: ['Dialogue and line timeline', 'Three scenarios in a data structure', 'Instant scenario switching'] },
      { title: 'Important note', items: ['No connection to a phone network', 'No live AI model or audio playback', 'A UI simulation built to demonstrate the concept'] },
    ],
    cta: {
      text: 'Let’s talk about how an AI telephone operator could work for your business — and what it should handle first.',
    },
    previewProject: 'ai-voice',
    coverAlt: 'Rendered phone of the MD KERN VOICE concept with its handset raised above a field of metal pins',
  },
];

export const projects: Record<Lang, ProjectContent[]> = { cs, en };

export function getProject(lang: Lang, slug: ProjectSlug): ProjectContent {
  const project = projects[lang].find((p) => p.slug === slug);
  if (!project) throw new Error(`Unknown project: ${slug}`);
  return project;
}

export function getProjectIndex(slug: ProjectSlug): number {
  return projects.cs.findIndex((p) => p.slug === slug);
}
