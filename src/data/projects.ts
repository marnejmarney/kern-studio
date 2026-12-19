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
      'Tmavý, smyslný koncept fine dining restaurace s důrazem na atmosféru, menu a rezervace.',
    format: 'Jednostránkový web s rezervačním tokem',
    focus: 'Atmosféra, menu, rezervace',
    overview: {
      lead: 'NOIR je koncept restaurace, kde se hosté nerozhodují podle dlouhého seznamu — rozhodují se podle pocitu. Web měl tento pocit zprostředkovat okamžitě.',
      body: [
        'Návrh staví na temném plátně, velkých fotografiích jídla a klidné typografii, která nechává vyniknout obsah. Každá sekce má jediný úkol: přiblížit chuť večera ještě předtím, než host překročí práh.',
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
      { title: 'Interaktivní menu', text: 'Chody přepínané v tabech — od předkrmů po dezerty a degustační menu.' },
      { title: 'Rezervační formulář', text: 'Datum, čas, počet hostů a kontakt s okamžitou validací (v demu bez reálné rezervace).' },
      { title: 'Atmosférická galerie', text: 'Mřížka fotografií s lightboxem a ovládáním klávesnicí.' },
      { title: 'Otevírací hodiny', text: 'Přehledný blok s hodinami podle dnů v týdnu.' },
      { title: 'Lokace a kontakt', text: 'Místo konání, telefon a e-mail v jasně strukturovaném přehledu.' },
      { title: 'Mobilní optimalizace', text: 'Velké dotykové plochy, čitelná sazba a plynulé skrolování na telefonu.' },
    ],
    live: {
      intro: 'Koncept je plně proklikatelný v samostatné ukázce. Vyzkoušejte menu, galerii i rezervační formulář.',
      bullets: ['Přepínatelné menu podle chodů', 'Galerie s lightboxem', 'Rezervační formulář (ukázkový)', 'Otevírací hodiny a kontakt'],
    },
    mobileNotes: [
      'Titulek přes celou šířku s jasným CTA na rezervaci.',
      'Menu se na mobilu změní v přehledný seznam chodů s cenami.',
      'Rezervační formulář používá velké dotykové plochy a nativní výběry data a času.',
      'Galerie se zobrazí ve dvou sloupcích, lightbox nabízí pohodlné zavření a listování.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — statický výstup', 'Sémantické HTML a moderní CSS', 'Vanilla TypeScript pro interakce'] },
      { title: 'Obsah', items: ['Menu a ceny v datové struktuře', 'Připraveno pro lokalizaci CZ / EN', 'Snadné napojení na headless CMS'] },
      { title: 'Přístupnost a výkon', items: ['Taby a lightbox ovladatelné klávesnicí', 'Respektuje prefers-reduced-motion', 'Optimalizované barevné obrázky s lazy loadingem'] },
    ],
    cta: {
      text: 'Vytvoříme restauraci digitální zážitek, který hosty přivede ke stolu — a připraví je na to, co ochutnají.',
    },
    previewProject: 'new-website',
    coverAlt: 'Náhled konceptu webu restaurace NOIR s tmavou fotografií fine dining pokrmu',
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
      'Temný, přesný koncept prémiového autoservisu se službami, ceníkem a online poptávkou termínu.',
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
        'Vizuální identita čerpá z prostředí nočního studia: téměř černé plochy, ostré bílé linky a fotografie, kde světlo kreslí hrany vozu.',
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
      { title: 'Přehled služeb', text: 'Čtyři oblasti péče představené s ikonou, popisem a krátkým výčtem.' },
      { title: 'Ceník balíčků', text: 'Tři přehledné úrovně péče s jasným rozsahem a cenou od.' },
      { title: 'Poptávka termínu', text: 'Formulář s vozem, službou a preferovaným termínem (v demu bez odeslání).' },
      { title: 'Předvyplnění z ceníku', text: 'Výběr balíčku v ceníku automaticky nastaví službu ve formuláři.' },
      { title: 'Galerie detailů', text: 'Fotografie vozu a interiéru s jemným zoomem a lightboxem.' },
      { title: 'Kontakt a otevírací doba', text: 'Adresa, telefon a hodiny služeb v jednom přehledném bloku.' },
    ],
    live: {
      intro: 'Projděte si živý koncept od úvodní obrazovky po objednání termínu. Vše je propojené a připravené k vyzkoušení.',
      bullets: ['Služby a ceník balíčků', 'Propojení ceníku s formulářem', 'Galerie s lightboxem', 'Poptávka termínu (ukázková)'],
    },
    mobileNotes: [
      'Hero s vozem přes celou šířku a výrazným CTA na objednání.',
      'Ceník se na mobilu zobrazí pod sebou jako přehledné karty.',
      'Galerie používá horizontální přetahování prstem.',
      'Formulář využívá nativní výběry data a velké dotykové plochy.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — statický výstup', 'CSS Grid a custom properties', 'Vanilla TypeScript pro interakce'] },
      { title: 'Interakce', items: ['Propojení ceníku s formulářem', 'Lightbox galerie', 'Animace řízené scrollovým observerem'] },
      { title: 'Přístupnost a výkon', items: ['Klávesnicová obsluha všech prvků', 'Respektuje prefers-reduced-motion', 'Lazy-loading obrázků a iframe obsahu'] },
    ],
    cta: {
      text: 'Postavíme váš autoservis na web, který vypadá stejně precizně jako práce, kterou odvádíte v dílně.',
    },
    previewProject: 'new-website',
    coverAlt: 'Náhled konceptu webu VANTA Auto Atelier s tmavou fotografií sportovního vozu',
  },
  {
    slug: 'real-estate',
    index: '03',
    name: 'FORMA',
    category: 'Nemovitosti / Reality',
    tagline: 'Prostor, který přetrvá trendy.',
    summary:
      'Světlý editoriální koncept realitní kanceláře, který staví architekturu a fotografie do středu pozornosti — s vyhledáváním, filtry a detailem nemovitosti.',
    cardDesc:
      'Světlý editoriální koncept realitní kanceláře s vyhledáváním, filtry a detailem nemovitosti.',
    format: 'Jednostránkový web s filtrováním a modálním detailem',
    focus: 'Nabídka, vyhledávání, detail nemovitosti',
    overview: {
      lead: 'FORMA je koncept realitní značky pro klienty, kteří hledají klid, soukromí a nadčasovou architekturu. Web místo přehlídky inzerátů nabízí kurátorovanou kolekci nemovitostí.',
      body: [
        'Světlé plátno, velké fotografie a editoriální sazba dávají architektuře prostor, který si zaslouží. Každá nemovitost má vlastní kartu s tím nejdůležitějším: místem, cenou a základními parametry.',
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
        { title: 'Velké fotografie', text: 'Obrázek je hlavní obsah — text ho pouze doplňuje.' },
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
      { title: 'Vyhledávání a filtry', text: 'Vyhledávání podle lokality a filtr podle typu nemovitosti v reálném čase.' },
      { title: 'Karty nemovitostí', text: 'Fotografie, lokalita, cena a parametry v přehledné mřížce.' },
      { title: 'Detail nemovitosti', text: 'Modální okno s galerií, popisem, parametry a energetickými údaji.' },
      { title: 'Galerie s náhledy', text: 'Přepínání fotek nemovitosti pomocí náhledů nebo klávesnice.' },
      { title: 'Poptávkový formulář', text: 'Zájem o prohlídku přímo v detailu nemovitosti (ukázkový, bez odeslání).' },
      { title: 'Kontakt na specialistu', text: 'Místo pro jméno, roli a kontakt obchodního zástupce.' },
    ],
    live: {
      intro: 'Vyzkoušejte vyhledávání, filtry i otevření detailu vybrané nemovitosti. Všechna data jsou ukázková.',
      bullets: ['Šest ukázkových nemovitostí', 'Filtr podle typu a hledání lokality', 'Detail nemovitosti s galerií', 'Poptávka prohlídky (ukázková)'],
    },
    mobileNotes: [
      'Hero s architekturou a vyhledávací lištou přizpůsobenou palci.',
      'Filtry se zobrazí jako horizontálně posuvné chipy.',
      'Karty nemovitostí se na mobilu řadí pod sebe s velkou fotografií.',
      'Detail nemovitosti se otevře přes celou obrazovku jako spodní panel.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — statický výstup', 'CSS Grid a container queries', 'Vanilla TypeScript pro filtry a dialog'] },
      { title: 'Data', items: ['Nemovitosti v typované datové struktuře', 'Klientské filtrování bez načítání', 'Připraveno pro napojení na CMS nebo API'] },
      { title: 'Přístupnost a výkon', items: ['Nativní dialog s správou fokusu', 'Klávesnicová obsluha galerie a filtrů', 'Optimalizované responzivní obrázky'] },
    ],
    cta: {
      text: 'Vytvoříme realitní web, který prodává atmosféru domova ještě před první prohlídkou.',
    },
    previewProject: 'new-website',
    coverAlt: 'Náhled konceptu webu FORMA Private Real Estate s fotografií minimalistické vily',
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
      'Minimalistické rozhraní AI telefonního operátora s waveformem, přepisem hovoru a scénáři.',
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
        'Zvuk jsme převedli do vizuálního jazyka: rytmické sloupce waveformu se hýbou podle toho, zda hovor běží, je pozastavený nebo skončil. Stav hovoru je vždy čitelný na první pohled.',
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
      { title: 'Animovaný waveform', text: 'Vizualizace reaguje na stav přehrávání a zůstává čitelná i bez animace.' },
      { title: 'Přepis v reálném čase', text: 'Jednotlivé repliky se odhalují podle časové osy scénáře.' },
      { title: 'Tři obchodní scénáře', text: 'Restaurace, autoservis a nemovitosti s vlastními dialogy a časováním.' },
      { title: 'Vysvětlení schopností', text: 'Srozumitelné body a CTA pro nezávaznou konzultaci.' },
    ],
    live: {
      intro: 'Spusťte simulaci, přepínejte scénáře a sledujte průběh hovoru včetně časové osy a přepisu.',
      bullets: ['Tři ukázkové scénáře', 'Play / Pause / Replay', 'Přepis v reálném čase', 'Jasné označení simulace'],
    },
    mobileNotes: [
      'Ovládací panel a přepis se na mobilu řadí pod sebe.',
      'Tlačítka Play a Pause mají dostatečnou dotykovou plochu.',
      'Scénáře se přepínají horizontálními taby.',
      'Waveform zůstává čitelný a nepřetéká mimo obrazovku.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — statický výstup', 'CSS animace waveformu', 'Vanilla TypeScript stavový automat přehrávání'] },
      { title: 'Simulace', items: ['Časová osa dialogu a replik', 'Tři scénáře v datové struktuře', 'Přepínání scénářů bez načítání'] },
      { title: 'Důležité upozornění', items: ['Žádné napojení na telefonní síť', 'Žádný živý AI model ani přehrávané audio', 'Jde o UI simulaci pro ukázku možností'] },
    ],
    cta: {
      text: 'Probereme, jak by AI telefonní operátor mohl fungovat ve vaší firmě — a co by měl umět jako první.',
    },
    previewProject: 'ai-voice',
    coverAlt: 'Náhled konceptu MD KERN VOICE s tmavým rozhraním, waveformem a panelem příchozího hovoru',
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
      'A dark, sensory fine-dining concept built around atmosphere, menu and reservations.',
    format: 'Single-page site with a reservation flow',
    focus: 'Atmosphere, menu, reservations',
    overview: {
      lead: 'NOIR is a restaurant concept where guests do not decide from a long list — they decide from a feeling. The website had to communicate that feeling immediately.',
      body: [
        'The design is built on a dark canvas, large food photography and calm typography that lets the content breathe. Every section has a single job: to bring the taste of the evening closer before a guest ever walks through the door.',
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
      { title: 'Interactive menu', text: 'Courses switched through tabs — from starters to desserts and the tasting menu.' },
      { title: 'Reservation form', text: 'Date, time, party size and contact details with instant validation (demo only — no real booking).' },
      { title: 'Atmospheric gallery', text: 'A photographic grid with a keyboard-friendly lightbox.' },
      { title: 'Opening hours', text: 'A clear block showing hours day by day.' },
      { title: 'Location and contact', text: 'Venue, phone and email in a clearly structured overview.' },
      { title: 'Mobile optimisation', text: 'Large touch targets, legible typography and smooth scrolling on phones.' },
    ],
    live: {
      intro: 'The concept is fully clickable in a standalone demo. Try the menu, the gallery and the reservation form.',
      bullets: ['Tabbed menu by course', 'Gallery with lightbox', 'Reservation form (demo only)', 'Opening hours and contact'],
    },
    mobileNotes: [
      'Full-width headline with a clear reservation call to action.',
      'The menu becomes a clean course-by-course list with prices.',
      'The reservation form uses large touch targets and native date and time inputs.',
      'The gallery displays in two columns with an easy-to-close lightbox.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — static output', 'Semantic HTML and modern CSS', 'Vanilla TypeScript for interactions'] },
      { title: 'Content', items: ['Menu and prices in a data structure', 'Ready for CZ / EN localisation', 'Easy to connect to a headless CMS'] },
      { title: 'Accessibility & performance', items: ['Keyboard-operable tabs and lightbox', 'Respects prefers-reduced-motion', 'Optimised colour imagery with lazy loading'] },
    ],
    cta: {
      text: 'We will turn your restaurant into a digital experience that brings guests to the table — and sets the stage for what they are about to taste.',
    },
    previewProject: 'new-website',
    coverAlt: 'Preview of the NOIR restaurant website concept with a dark fine-dining photograph',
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
      'A dark, precise premium car-service concept with services, pricing and online appointment requests.',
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
        'The visual identity borrows from a night studio: near-black surfaces, sharp white lines and photography where light draws the edges of the car.',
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
      { title: 'Services overview', text: 'Four areas of care, each with an icon, description and short list.' },
      { title: 'Package pricing', text: 'Three clear levels of care with transparent scope and starting prices.' },
      { title: 'Appointment request', text: 'A form with vehicle, service and preferred date (demo only — nothing is sent).' },
      { title: 'Pricing-to-form link', text: 'Choosing a package in the pricing section pre-selects the service in the form.' },
      { title: 'Detail gallery', text: 'Photos of the car and interior with a subtle zoom and lightbox.' },
      { title: 'Contact and hours', text: 'Address, phone and opening hours in one clear block.' },
    ],
    live: {
      intro: 'Walk through the live concept from the opening screen to the appointment request. Everything is connected and ready to try.',
      bullets: ['Services and package pricing', 'Pricing linked to the booking form', 'Gallery with lightbox', 'Appointment request (demo only)'],
    },
    mobileNotes: [
      'Full-width hero with the car and a strong booking call to action.',
      'Pricing stacks into clear cards on mobile.',
      'The gallery can be swiped horizontally with a finger.',
      'The form uses native date inputs and large touch targets.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — static output', 'CSS Grid and custom properties', 'Vanilla TypeScript for interactions'] },
      { title: 'Interactions', items: ['Pricing linked to the booking form', 'Gallery lightbox', 'Scroll-observer driven animations'] },
      { title: 'Accessibility & performance', items: ['Every control keyboard accessible', 'Respects prefers-reduced-motion', 'Lazy-loaded images and embedded content'] },
    ],
    cta: {
      text: 'We will put your car service online with a website that looks as precise as the work you do in the workshop.',
    },
    previewProject: 'new-website',
    coverAlt: 'Preview of the VANTA Auto Atelier website concept with a dark sports car photograph',
  },
  {
    slug: 'real-estate',
    index: '03',
    name: 'FORMA',
    category: 'Real Estate / Property',
    tagline: 'Spaces that outlast trends.',
    summary:
      'A light editorial real-estate concept that puts architecture and photography first — with search, filters and a complete property detail view.',
    cardDesc:
      'A light editorial real-estate concept with search, filtering and a complete property detail view.',
    format: 'Single-page site with filtering and a modal detail view',
    focus: 'Listings, search, property details',
    overview: {
      lead: 'FORMA is a real-estate concept for clients looking for calm, privacy and timeless architecture. Instead of a wall of classifieds, the website offers a curated collection of properties.',
      body: [
        'A light canvas, large photography and editorial typography give architecture the room it deserves. Every property has its own card with what matters most: location, price and key parameters.',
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
        { title: 'Large photography', text: 'The image is the main content — text only supports it.' },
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
      { title: 'Search and filters', text: 'Location search and property-type filtering in real time.' },
      { title: 'Property cards', text: 'Photography, location, price and key parameters in a clean grid.' },
      { title: 'Property detail', text: 'A modal window with gallery, description, specifications and energy data.' },
      { title: 'Gallery with thumbnails', text: 'Switch between property photos with thumbnails or the keyboard.' },
      { title: 'Inquiry form', text: 'Request a viewing directly inside the property detail (demo only, nothing is sent).' },
      { title: 'Specialist contact', text: 'A dedicated place for the agent’s name, role and contact details.' },
    ],
    live: {
      intro: 'Try the search, the filters and open the detail of a selected property. All data is illustrative.',
      bullets: ['Six example properties', 'Type filter and location search', 'Property detail with gallery', 'Viewing inquiry (demo only)'],
    },
    mobileNotes: [
      'A hero with architecture and a search bar built for thumbs.',
      'Filters become a horizontally scrollable row of chips.',
      'Property cards stack vertically with a large photograph.',
      'The property detail opens as a full-height bottom sheet.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — static output', 'CSS Grid and container queries', 'Vanilla TypeScript for filters and dialog'] },
      { title: 'Data', items: ['Properties in a typed data structure', 'Client-side filtering with no page reloads', 'Ready to connect to a CMS or API'] },
      { title: 'Accessibility & performance', items: ['Native dialog with focus management', 'Keyboard control for gallery and filters', 'Optimised responsive imagery'] },
    ],
    cta: {
      text: 'We will create a real-estate website that sells the feeling of home before the first viewing.',
    },
    previewProject: 'new-website',
    coverAlt: 'Preview of the FORMA Private Real Estate website concept with a minimalist villa photograph',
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
      'A minimalist AI telephone operator interface with waveform, live transcript and business scenarios.',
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
        'We translated sound into a visual language: rhythmic columns of the waveform move with whether a call is running, paused or finished. The call state is always readable at a glance.',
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
      { title: 'Animated waveform', text: 'The visualisation reacts to the playback state and remains legible without motion.' },
      { title: 'Real-time transcript', text: 'Individual lines are revealed according to the scenario timeline.' },
      { title: 'Three business scenarios', text: 'Restaurant, automotive and real estate, each with its own dialogue and timing.' },
      { title: 'Capability overview', text: 'Clear explanatory points and a call to action for an informal consultation.' },
    ],
    live: {
      intro: 'Start the simulation, switch scenarios and follow the call timeline and transcript.',
      bullets: ['Three example scenarios', 'Play / Pause / Replay', 'Real-time transcript', 'The simulation is clearly labelled'],
    },
    mobileNotes: [
      'The control panel and transcript stack vertically on mobile.',
      'Play and Pause buttons have generous touch targets.',
      'Scenarios switch through horizontal tabs.',
      'The waveform stays legible and never overflows the screen.',
    ],
    tech: [
      { title: 'Frontend', items: ['Astro — static output', 'CSS waveform animation', 'Vanilla TypeScript playback state machine'] },
      { title: 'Simulation', items: ['Dialogue and line timeline', 'Three scenarios in a data structure', 'Instant scenario switching'] },
      { title: 'Important note', items: ['No connection to a phone network', 'No live AI model or audio playback', 'A UI simulation built to demonstrate the concept'] },
    ],
    cta: {
      text: 'Let’s talk about how an AI telephone operator could work for your business — and what it should handle first.',
    },
    previewProject: 'ai-voice',
    coverAlt: 'Preview of the MD KERN VOICE concept with a dark interface, waveform and incoming call panel',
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
