import type { Lang } from './routes';

export interface LegalSection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
}

export interface LegalDoc {
  title: string;
  eyebrow: string;
  metaTitle: string;
  description: string;
  updatedLabel: string;
  updatedValue: string;
  intro: string;
  notice: string;
  sections: LegalSection[];
}

/**
 * Who runs the site and controls the personal data (GDPR Art. 13).
 * A private person for now — no trade licence, so no company ID (IČO) or
 * registered office. Once a trade licence exists, add the IČO and address
 * here and to both privacy sections (required by § 435 of the Civil Code).
 */
const CONTROLLER_NAME = 'Martin Polášek';

const csPrivacy: LegalDoc = {
  title: 'Zásady ochrany osobních údajů',
  eyebrow: 'PRÁVNÍ INFORMACE',
  metaTitle: 'Zásady ochrany osobních údajů | MD KERN®',
  description:
    'Jak MD KERN® nakládá s údaji, které odešlete prostřednictvím kontaktního formuláře nebo e-mailu. Zásady ochrany osobních údajů.',
  updatedLabel: 'Poslední aktualizace',
  updatedValue: '19. 12. 2026',
  intro:
    'Tento dokument popisuje, jaké údaje o vás zpracováváme, když nás kontaktujete prostřednictvím webu, a jak s nimi nakládáme.',
  notice:
    'Máte-li ke zpracování svých údajů jakýkoli dotaz, napište nám na contact@mdkern.com — odpovíme osobně.',
  sections: [
    {
      heading: '1. Správce osobních údajů',
      paragraphs: [
        `Správcem osobních údajů je ${CONTROLLER_NAME}, fyzická osoba, která provozuje tento web pod označením MD KERN®. Kontaktovat mě můžete na e-mailu contact@mdkern.com nebo telefonicky na +420 721 333 175.`,
      ],
    },
    {
      heading: '2. Jaké údaje zpracováváme',
      paragraphs: ['Údaje nám poskytujete dobrovolně, především prostřednictvím kontaktního formuláře nebo e-mailem:'],
      bullets: [
        'jméno a příjmení, název firmy,',
        'e-mailová adresa a telefonní číslo (nepovinné),',
        'informace o zamýšleném projektu, typu spolupráce a rozpočtu,',
        'obsah vaší zprávy a případné přílohy.',
      ],
    },
    {
      heading: '3. Účel a právní základ zpracování',
      paragraphs: [
        'Údaje zpracováváme za účelem vyřízení vašeho dotazu, přípravy nabídky a navazující komunikace. Právním základem je zpracování nezbytné pro provedení opatření před uzavřením smlouvy a náš oprávněný zájem odpovědět na váš dotaz. Pokud nám dáte výslovný souhlas, můžeme vám zasílat i obchodní sdělení.',
      ],
    },
    {
      heading: '4. Doba uchování',
      paragraphs: [
        'Údaje uchováváme po dobu potřebnou k vyřízení dotazu a následné spolupráce, nejdéle však po dobu vyžadovanou právními předpisy. Poté je vymažeme nebo anonymizujeme.',
      ],
    },
    {
      heading: '5. Komu údaje předáváme',
      paragraphs: [
        'Údaje nepředáváme třetím stranám pro marketingové účely. Přístup k nim mohou mít pouze tito zpracovatelé, a to jen v rozsahu nezbytném pro provoz:',
      ],
      bullets: [
        'Web3Forms (web3forms.com) — služba, která údaje z kontaktního formuláře přijme a doručí nám je e-mailem,',
        'GitHub Pages (GitHub, Inc.) — hosting tohoto webu,',
        'poskytovatel naší e-mailové schránky, kam poptávky přicházejí,',
        'případně poskytovatel účetních služeb, pokud z poptávky vznikne spolupráce.',
      ],
    },
    {
      heading: '6. Předání mimo EU',
      paragraphs: [
        'Někteří z uvedených zpracovatelů mohou údaje zpracovávat i mimo Evropskou unii. V takovém případě k předání dochází pouze za podmínek stanovených v kapitole V GDPR.',
      ],
    },
    {
      heading: '7. Vaše práva',
      paragraphs: ['Ve vztahu ke svým osobním údajům máte právo:'],
      bullets: [
        'na přístup k údajům a jejich kopii,',
        'na opravu nepřesných údajů,',
        'na výmaz (právo být zapomenut) a omezení zpracování,',
        'na přenositelnost údajů,',
        'vznést námitku proti zpracování a odvolat souhlas,',
        'podat stížnost u Úřadu pro ochranu osobních údajů.',
      ],
    },
    {
      heading: '8. Cookies a analytika',
      paragraphs: [
        'Web v základním nastavení nepoužívá marketingové ani profilovací cookies. Pokud v budoucnu nasadíme měření návštěvnosti, bude spuštěno pouze s vaším souhlasem a údaje budou v co největší míře anonymní.',
      ],
    },
    {
      heading: '9. Kontakt',
      paragraphs: [
        'S jakýmkoli dotazem ohledně zpracování osobních údajů se na nás můžete obrátit na contact@mdkern.com.',
      ],
    },
  ],
};

const csTerms: LegalDoc = {
  title: 'Obchodní podmínky',
  eyebrow: 'PRÁVNÍ INFORMACE',
  metaTitle: 'Obchodní podmínky | MD KERN®',
  description:
    'Základní podmínky spolupráce na tvorbě webových stránek, designu a AI automatizací. Obchodní podmínky studia MD KERN®.',
  updatedLabel: 'Platnost od',
  updatedValue: 'Doplňte datum před spuštěním',
  intro:
    'Tyto obchodní podmínky upravují spolupráci mezi studiem MD KERN® a objednatelem při tvorbě webových stránek, designu a souvisejících digitálních řešení. Před spuštěním webu je doplňte o skutečné údaje.',
  notice:
    'Šablona — před zveřejněním ji zkontrolujte s právníkem a doplňte identifikační údaje poskytovatele.',
  sections: [
    {
      heading: '1. Poskytovatel a objednatel',
      paragraphs: [
        'Poskytovatelem služeb je [Název společnosti], se sídlem [Sídlo], IČO [IČO], zapsaná v [Obchodní rejstřík] (dále jen „poskytovatel“). Objednatelem je osoba, která poskytovateli zadá zakázku (dále jen „objednatel“).',
      ],
    },
    {
      heading: '2. Předmět spolupráce',
      paragraphs: [
        'Předmětem spolupráce je návrh a vývoj webových stránek, vizuální identity, AI automatizací a souvisejících digitálních služeb v rozsahu popsaném v cenové nabídce nebo smlouvě. Konkrétní rozsah, termín a cena se sjednávají individuálně.',
      ],
    },
    {
      heading: '3. Ukázkové projekty',
      paragraphs: [
        'Projekty označené jako koncept, demonstrace nebo ukázka (včetně NOIR, VANTA, FORMA a MD KERN VOICE) jsou ilustrativní díla vytvořená za účelem představení možností. Nejde o realizace pro klienty ani o nabídku konkrétních produktů.',
      ],
      bullets: [
        'Formuláře v konceptech jsou ukázkové a neodesílají ani neukládají data.',
        'Simulace hovoru MD KERN VOICE není napojena na živý AI systém ani telefonní síť.',
        'Veškeré názvy, ceny, adresy a kontaktní údaje v konceptech jsou smyšlené.',
      ],
    },
    {
      heading: '4. Cenová nabídka a platby',
      paragraphs: [
        'Cena díla je stanovena v cenové nabídce. Není-li dohodnuto jinak, je cena splatná ve dvou částech: záloha před zahájením prací a doplatek po předání díla. Faktury jsou splatné ve lhůtě uvedené na faktuře.',
      ],
    },
    {
      heading: '5. Součinnost objednatele',
      paragraphs: [
        'Objednatel poskytuje poskytovateli včasné a úplné podklady (texty, podklady pro vizuální obsah, přístupy) a zpětnou vazbu. Prodlení na straně objednatele může prodloužit termín dodání.',
      ],
    },
    {
      heading: '6. Předání a revize',
      paragraphs: [
        'Dílo je předáno zpřístupněním nebo nasazením na dohodnutou infrastrukturu. Počet revizí a rozsah zapracovaných připomínek vychází z cenové nabídky. Práce nad rámec sjednaného rozsahu je účtována samostatně po vzájemné dohodě.',
      ],
    },
    {
      heading: '7. Práva duševního vlastnictví',
      paragraphs: [
        'Po úplném zaplacení ceny získává objednatel právo užívat finální dílo v rozsahu sjednaném ve smlouvě. Právo na koncepty, obecné postupy, komponenty a nástroje zůstává poskytovateli.',
      ],
    },
    {
      heading: '8. Záruka a odpovědnost',
      paragraphs: [
        'Poskytovatel odpovídá za to, že dílo odpovídá sjednanému rozsahu. Neodpovídá za obsah a funkcionalitu služeb třetích stran ani za škody vzniklé jejich výpadkem. Po předání díla poskytuje přiměřenou součinnost při odstranění zjištěných vad.',
      ],
    },
    {
      heading: '9. Ukončení spolupráce a rozhodné právo',
      paragraphs: [
        'Spolupráci lze ukončit písemnou dohodou nebo jednostranně v případech stanovených zákonem. Vztahy se řídí právním řádem České republiky a spory řeší příslušné soudy v České republice.',
      ],
    },
  ],
};

const enPrivacy: LegalDoc = {
  title: 'Privacy Policy',
  eyebrow: 'LEGAL INFORMATION',
  metaTitle: 'Privacy Policy | MD KERN®',
  description:
    'How MD KERN® handles the data you submit through the contact form or email. Privacy Policy.',
  updatedLabel: 'Last updated',
  updatedValue: '19 December 2026',
  intro:
    'This document describes what data we process about you when you contact us through this website and how we handle it.',
  notice:
    'If you have any question about how your data is processed, write to contact@mdkern.com — you will get a personal reply.',
  sections: [
    {
      heading: '1. Controller of personal data',
      paragraphs: [
        `The controller of your personal data is ${CONTROLLER_NAME}, a private individual who runs this website under the name MD KERN®. You can contact me at contact@mdkern.com or by phone at +420 721 333 175.`,
      ],
    },
    {
      heading: '2. What data we process',
      paragraphs: ['You provide data to us voluntarily, mainly through the contact form or by email:'],
      bullets: [
        'name and surname, company name,',
        'email address and phone number (optional),',
        'information about the intended project, type of cooperation and budget,',
        'the content of your message and any attachments.',
      ],
    },
    {
      heading: '3. Purpose and legal basis',
      paragraphs: [
        'We process your data to handle your inquiry, prepare an offer and continue communication. The legal basis is processing necessary to take steps before entering into a contract and our legitimate interest in responding to your inquiry. If you give explicit consent, we may also send you commercial communications.',
      ],
    },
    {
      heading: '4. Retention period',
      paragraphs: [
        'We keep your data for as long as needed to handle the inquiry and any follow-up cooperation, and no longer than required by law. After that, we delete or anonymise it.',
      ],
    },
    {
      heading: '5. Who we share data with',
      paragraphs: [
        'We do not share data with third parties for marketing purposes. Only the following processors may access it, and only to the extent necessary for operation:',
      ],
      bullets: [
        'Web3Forms (web3forms.com) — the service that receives the contact form data and delivers it to us by email,',
        'GitHub Pages (GitHub, Inc.) — hosting of this website,',
        'the provider of our email inbox, where inquiries are delivered,',
        'where applicable, our accounting provider if the inquiry leads to cooperation.',
      ],
    },
    {
      heading: '6. Transfers outside the EU',
      paragraphs: [
        'Some of the processors listed above may process data outside the European Union. In that case, data is only transferred under the conditions set out in Chapter V of the GDPR.',
      ],
    },
    {
      heading: '7. Your rights',
      paragraphs: ['In relation to your personal data you have the right to:'],
      bullets: [
        'access your data and obtain a copy,',
        'rectify inaccurate data,',
        'erasure (the right to be forgotten) and restriction of processing,',
        'data portability,',
        'object to processing and withdraw consent,',
        'lodge a complaint with the supervisory authority (in the Czech Republic, the Office for Personal Data Protection).',
      ],
    },
    {
      heading: '8. Cookies and analytics',
      paragraphs: [
        'By default, this website uses no marketing or profiling cookies. If we introduce analytics in the future, it will run only with your consent and the data will be anonymised as far as possible.',
      ],
    },
    {
      heading: '9. Contact',
      paragraphs: ['For any questions about the processing of personal data, contact us at contact@mdkern.com.'],
    },
  ],
};

const enTerms: LegalDoc = {
  title: 'Terms & Conditions',
  eyebrow: 'LEGAL INFORMATION',
  metaTitle: 'Terms & Conditions | MD KERN®',
  description:
    'Basic terms of cooperation for web design, development and AI automation. MD KERN® Terms & Conditions.',
  updatedLabel: 'Effective from',
  updatedValue: 'Add a date before launch',
  intro:
    'These Terms & Conditions govern cooperation between MD KERN® and the client on websites, design and related digital solutions. Add the actual provider details before launch.',
  notice:
    'Template — review with a lawyer and add the provider’s identification details before publishing.',
  sections: [
    {
      heading: '1. Provider and client',
      paragraphs: [
        'The provider of the services is [Company name], registered office [Registered office], company ID [Company ID], registered with [Commercial register] (the “provider”). The client is the person who commissions work from the provider (the “client”).',
      ],
    },
    {
      heading: '2. Scope of cooperation',
      paragraphs: [
        'The subject of cooperation is the design and development of websites, visual identity, AI automation and related digital services to the extent described in the quotation or contract. The specific scope, deadline and price are agreed individually.',
      ],
    },
    {
      heading: '3. Demonstration projects',
      paragraphs: [
        'Projects labelled as concepts, demonstrations or samples (including NOIR, VANTA, FORMA and MD KERN VOICE) are illustrative works created to present capabilities. They are not commissioned client work and do not offer specific products.',
      ],
      bullets: [
        'Forms in the concepts are demos and do not send or store any data.',
        'The MD KERN VOICE call simulation is not connected to a live AI system or telephone network.',
        'All names, prices, addresses and contact details in the concepts are fictional.',
      ],
    },
    {
      heading: '4. Quotation and payments',
      paragraphs: [
        'The price is set out in the quotation. Unless agreed otherwise, it is payable in two parts: a deposit before work begins and the balance upon delivery. Invoices are due within the period stated on the invoice.',
      ],
    },
    {
      heading: '5. Client cooperation',
      paragraphs: [
        'The client provides timely and complete materials (texts, visual assets, access credentials) and feedback. Delays on the client’s side may extend the delivery date.',
      ],
    },
    {
      heading: '6. Delivery and revisions',
      paragraphs: [
        'The work is delivered by making it available or deploying it to the agreed infrastructure. The number of revisions and the scope of incorporated comments follow the quotation. Work beyond the agreed scope is charged separately by mutual agreement.',
      ],
    },
    {
      heading: '7. Intellectual property',
      paragraphs: [
        'Upon full payment, the client receives the right to use the final work to the extent agreed in the contract. Rights to concepts, general methods, components and tools remain with the provider.',
      ],
    },
    {
      heading: '8. Warranty and liability',
      paragraphs: [
        'The provider is responsible for the work matching the agreed scope. It is not liable for the content or functionality of third-party services or for damage caused by their outage. After delivery, the provider gives reasonable assistance in fixing defects found.',
      ],
    },
    {
      heading: '9. Termination and governing law',
      paragraphs: [
        'Cooperation may be terminated by written agreement or unilaterally in cases provided by law. The relationship is governed by the laws of the Czech Republic and disputes are resolved by the competent courts of the Czech Republic.',
      ],
    },
  ],
};

export const legalDocs: Record<Lang, { privacy: LegalDoc; terms: LegalDoc }> = {
  cs: { privacy: csPrivacy, terms: csTerms },
  en: { privacy: enPrivacy, terms: enTerms },
};
