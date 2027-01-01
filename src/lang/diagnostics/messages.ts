/**
 * Error messages in the reader's language and dialect (`src/lang/diagnostics/messages.ts`).
 *
 * The compilers, runtimes and the editor linter report problems as English
 * text. This catalogue gives each known message an id and its arguments
 * (`describeError`), and renders it again in English, Bulgarian, Spanish,
 * French or German (`renderMessage`), with every sdev keyword in the message
 * spelled the way the active dialect spells it — so a Сдев program that is
 * missing an `end` is told that „край“ is missing.
 *
 * The linter builds its messages from this catalogue (`catalogMessage`); the
 * IDE and `sdev run` pass every run error through `localizeError`. A message
 * the catalogue does not know is shown unchanged.
 *
 * Kept free of other imports so the editor's startup linting can use it.
 */

export type MessageLang = 'en' | 'bg' | 'es' | 'fr' | 'de';
export const MESSAGE_LANGS: readonly MessageLang[] = ['en', 'bg', 'es', 'fr', 'de'];

/** the part of a dialect the messages need: canonical word -> dialect word */
export interface MessageDialect {
  names?: Record<string, string>;
  meta?: { languages?: string[]; name?: string };
}

export type MessageId =
  | 'understander-sign-in'
  | 'understander-incomplete'
  | 'unknown-function'
  | 'wrong-arg-count'
  | 'missing-end'
  | 'unexpected-else'
  | 'unexpected-end'
  | 'unexpected-word'
  | 'expected-before-eol'
  | 'expected-token'
  | 'outside-loop'
  | 'list-join-needs-library'
  | 'divide-by-zero'
  | 'undefined-variable'
  | 'fixed-variable'
  | 'local-shadows-top-level'
  | 'untyped-float-math'
  | 'not-compiled'
  | 'unterminated-string'
  | 'unclosed-parens'
  | 'extra-parens'
  | 'unclosed-brackets'
  | 'extra-brackets'
  | 'unclosed-blocks'
  | 'extra-block-closers'
  | 'threw-list'
  | 'threw-tome'
  | 'threw-function'
  | 'threw-empty'
  | 'too-deep';

export type MessageArgs = Record<string, string | number>;

type Templates = Record<MessageLang, string>;

/*
 * Placeholders: `{name}` is an argument; `{kw:end}` is the keyword `end` in the
 * dialect; `{word:name}` is the argument `name` read as a canonical word and
 * spelled in the dialect (keywords and built-in functions alike).
 */
const CATALOG: Record<MessageId, Templates> = {
  'understander-incomplete': {
    en: 'No-Syntax could not finish understanding this file. Your code was not run or saved as a successful translation. Check the AI connection in Settings, or simplify the unresolved instructions and try again.',
    bg: 'No-Syntax не успя да разбере целия файл. Кодът не е изпълнен или запазен като успешен превод. Проверете AI връзката в Настройки или опростете неразбраните инструкции и опитайте отново.',
    es: 'No-Syntax no pudo interpretar todo el archivo. El código no se ejecutó ni se guardó como traducción correcta. Revisa la conexión de IA en Ajustes o simplifica las instrucciones pendientes e inténtalo de nuevo.',
    fr: 'No-Syntax n’a pas pu interpréter tout le fichier. Le code n’a été ni exécuté ni enregistré comme traduction réussie. Vérifiez la connexion IA dans les réglages ou simplifiez les instructions restantes et réessayez.',
    de: 'No-Syntax konnte die Datei nicht vollständig verstehen. Der Code wurde weder ausgeführt noch als erfolgreiche Übersetzung gespeichert. Prüfen Sie die KI-Verbindung in den Einstellungen oder vereinfachen Sie die ungeklärten Anweisungen und versuchen Sie es erneut.',
  },
  'understander-sign-in': {
    en: 'Sign in to use website AI for No-Syntax, or turn off website AI in Settings to use local understanding only.',
    bg: 'Влезте в профила си за уеб AI в No-Syntax или изключете уеб AI в Настройки, за да използвате само локалното разбиране.',
    es: 'Inicia sesión para usar la IA del sitio en No-Syntax, o desactívala en Ajustes para usar solo la interpretación local.',
    fr: 'Connectez-vous pour utiliser l’IA du site dans No-Syntax, ou désactivez-la dans les réglages pour utiliser uniquement l’interprétation locale.',
    de: 'Melden Sie sich für die Website-KI in No-Syntax an, oder deaktivieren Sie sie in den Einstellungen, um nur die lokale Interpretation zu nutzen.',
  },
  'unknown-function': {
    en: 'unknown function {word:fn} — define it with “{kw:to} {word:fn} …” or check the spelling',
    bg: 'непозната функция {word:fn} — дефинирайте я с „{kw:to} {word:fn} …“ или проверете как е изписана',
    es: 'función desconocida {word:fn}: defínala con «{kw:to} {word:fn} …» o revise cómo está escrita',
    fr: 'fonction inconnue {word:fn} — définissez-la avec « {kw:to} {word:fn} … » ou vérifiez l’orthographe',
    de: 'unbekannte Funktion {word:fn} – definieren Sie sie mit „{kw:to} {word:fn} …“ oder prüfen Sie die Schreibweise',
  },
  'wrong-arg-count': {
    en: '{word:fn} takes {want} argument(s), but was given {got}',
    bg: '{word:fn} приема {want} аргумент(а), а получи {got}',
    es: '{word:fn} espera {want} argumento(s), pero recibió {got}',
    fr: '{word:fn} attend {want} argument(s), mais en a reçu {got}',
    de: '{word:fn} erwartet {want} Argument(e), bekam aber {got}',
  },
  'missing-end': {
    en: 'the program ended inside a block — is an “{kw:end}” missing?',
    bg: 'програмата свърши вътре в блок — липсва ли „{kw:end}“?',
    es: 'el programa terminó dentro de un bloque: ¿falta un «{kw:end}»?',
    fr: 'le programme se termine à l’intérieur d’un bloc — manque-t-il un « {kw:end} » ?',
    de: 'das Programm endet mitten in einem Block – fehlt ein „{kw:end}“?',
  },
  'unexpected-else': {
    en: '“{kw:else}” has no matching “{kw:if}” above it',
    bg: '„{kw:else}“ няма съответно „{kw:if}“ над себе си',
    es: '«{kw:else}» no tiene un «{kw:if}» correspondiente encima',
    fr: '« {kw:else} » n’a pas de « {kw:if} » correspondant au-dessus',
    de: '„{kw:else}“ hat kein passendes „{kw:if}“ darüber',
  },
  'unexpected-end': {
    en: 'an extra “{kw:end}” — there is no open block to close here',
    bg: 'излишно „{kw:end}“ — тук няма отворен блок за затваряне',
    es: 'un «{kw:end}» de más: aquí no hay ningún bloque abierto que cerrar',
    fr: 'un « {kw:end} » en trop — aucun bloc ouvert à fermer ici',
    de: 'ein „{kw:end}“ zu viel – hier ist kein offener Block zu schließen',
  },
  'unexpected-word': {
    en: '“{word:word}” is not expected here',
    bg: '„{word:word}“ не се очаква тук',
    es: '«{word:word}» no se espera aquí',
    fr: '« {word:word} » n’est pas attendu ici',
    de: '„{word:word}“ ist hier nicht erwartet',
  },
  'expected-before-eol': {
    en: 'the line ended before “{want}” — is it missing?',
    bg: 'редът свърши преди „{want}“ — липсва ли?',
    es: 'la línea terminó antes de «{want}»: ¿falta?',
    fr: 'la ligne se termine avant « {want} » — manque-t-il ?',
    de: 'die Zeile endet vor „{want}“ – fehlt es?',
  },
  'expected-token': {
    en: 'expected “{want}” but found “{word:got}”',
    bg: 'очаква се „{want}“, а има „{word:got}“',
    es: 'se esperaba «{want}» pero se encontró «{word:got}»',
    fr: '« {want} » attendu, mais « {word:got} » trouvé',
    de: '„{want}“ erwartet, aber „{word:got}“ gefunden',
  },
  'outside-loop': {
    en: '“{word:word}” can only be used inside a loop',
    bg: '„{word:word}“ може да се ползва само в цикъл',
    es: '«{word:word}» solo se puede usar dentro de un bucle',
    fr: '« {word:word} » ne peut être utilisé que dans une boucle',
    de: '„{word:word}“ ist nur innerhalb einer Schleife erlaubt',
  },
  'list-join-needs-library': {
    en: 'joining lists with + needs “{kw:use} "{path}"” at the top of the file',
    bg: 'свързването на списъци с + изисква „{kw:use} "{path}"“ в началото на файла',
    es: 'unir listas con + necesita «{kw:use} "{path}"» al principio del archivo',
    fr: 'joindre des listes avec + demande « {kw:use} "{path}" » en haut du fichier',
    de: 'Listen mit + zu verbinden braucht „{kw:use} "{path}"“ am Anfang der Datei',
  },
  'divide-by-zero': {
    en: 'division by zero',
    bg: 'деление на нула',
    es: 'división por cero',
    fr: 'division par zéro',
    de: 'Division durch null',
  },
  'undefined-variable': {
    en: '“{name}” has no value yet — give it one before this line',
    bg: '„{name}“ още няма стойност — дайте ѝ стойност преди този ред',
    es: '«{name}» aún no tiene valor: dele uno antes de esta línea',
    fr: '« {name} » n’a pas encore de valeur — donnez-lui-en une avant cette ligne',
    de: '„{name}“ hat noch keinen Wert – geben Sie ihm vor dieser Zeile einen',
  },
  'local-shadows-top-level': {
    en: '“{name}” is read before it is set inside “{fn}”: a name you {kw:set} inside a function is new there, so the top-level “{name}” never changes — return the new value instead, or keep shared state in a list and {kw:set} its item',
    bg: '„{name}“ се чете, преди да е зададено, вътре в „{fn}“: име, което {kw:set} във функция, е ново там, затова „{name}“ от най-горното ниво не се променя — върнете новата стойност или пазете общото състояние в списък и {kw:set} негов елемент',
    es: '«{name}» se lee antes de asignarse dentro de «{fn}»: un nombre que usas con {kw:set} dentro de una función es nuevo allí, así que «{name}» del nivel superior nunca cambia; devuelve el nuevo valor o guarda el estado compartido en una lista y usa {kw:set} en su elemento',
    fr: '« {name} » est lu avant d’être défini dans « {fn} » : un nom utilisé avec {kw:set} dans une fonction y est nouveau, donc « {name} » du niveau supérieur ne change jamais — renvoyez la nouvelle valeur, ou gardez l’état partagé dans une liste et faites {kw:set} sur son élément',
    de: '„{name}“ wird in „{fn}“ gelesen, bevor es gesetzt wird: ein Name, den Sie in einer Funktion mit {kw:set} setzen, ist dort neu, deshalb ändert sich „{name}“ der obersten Ebene nie – geben Sie den neuen Wert zurück oder halten Sie gemeinsamen Zustand in einer Liste und setzen Sie mit {kw:set} ihr Element',
  },
  'untyped-float-math': {
    en: 'float arithmetic on {detail}: the compiler only knows a value is a float when it comes from a float literal or a float function such as {word:fn} — keep floats in variables set that way, or keep whole numbers and convert them with {word:fn}',
    bg: 'аритметика с дробни числа върху {detail}: компилаторът знае, че стойността е дробна, само когато идва от дробен литерал или дробна функция като {word:fn} — пазете дробните числа в така зададени променливи или пазете цели числа и ги превръщайте с {word:fn}',
    es: 'aritmética de coma flotante con {detail}: el compilador solo sabe que un valor es flotante cuando viene de un literal flotante o de una función flotante como {word:fn}; guarda los flotantes en variables asignadas así, o guarda enteros y conviértelos con {word:fn}',
    fr: 'calcul en virgule flottante sur {detail} : le compilateur ne sait qu’une valeur est flottante que si elle vient d’un littéral flottant ou d’une fonction flottante comme {word:fn} — gardez les flottants dans des variables définies ainsi, ou gardez des entiers et convertissez-les avec {word:fn}',
    de: 'Gleitkomma-Rechnung mit {detail}: der Compiler weiß nur dann, dass ein Wert eine Gleitkommazahl ist, wenn er aus einem Gleitkomma-Literal oder einer Gleitkomma-Funktion wie {word:fn} stammt – halten Sie Gleitkommazahlen in so gesetzten Variablen, oder halten Sie ganze Zahlen und wandeln Sie sie mit {word:fn} um',
  },
  'fixed-variable': {
    en: '“{name}” is fixed and cannot be given a new value',
    bg: '„{name}“ е постоянна и не може да получи нова стойност',
    es: '«{name}» es fija y no puede recibir un valor nuevo',
    fr: '« {name} » est fixe et ne peut pas recevoir de nouvelle valeur',
    de: '„{name}“ ist fest und kann keinen neuen Wert bekommen',
  },
  'not-compiled': {
    en: 'the self-hosted sdev compiler cannot compile this yet: {detail}',
    bg: 'самостоятелният компилатор на sdev още не може да преведе това: {detail}',
    es: 'el compilador autoalojado de sdev aún no puede compilar esto: {detail}',
    fr: 'le compilateur autohébergé de sdev ne sait pas encore compiler ceci : {detail}',
    de: 'der selbst gehostete sdev-Compiler kann das noch nicht übersetzen: {detail}',
  },
  'unterminated-string': {
    en: 'Unterminated string starting on line {line}.',
    bg: 'текстът в кавички, започващ на ред {line}, не е затворен',
    es: 'el texto entre comillas que empieza en la línea {line} nunca se cierra',
    fr: 'le texte entre guillemets qui commence à la ligne {line} n’est jamais fermé',
    de: 'der Text in Anführungszeichen ab Zeile {line} wird nie geschlossen',
  },
  'unclosed-parens': {
    en: '{count} unclosed parenthesis',
    bg: 'незатворени скоби „(“: {count}',
    es: '{count} paréntesis sin cerrar',
    fr: '{count} parenthèse(s) non fermée(s)',
    de: '{count} nicht geschlossene Klammer(n)',
  },
  'extra-parens': {
    en: '{count} extra closing parens',
    bg: 'излишни затварящи скоби „)“: {count}',
    es: '{count} paréntesis de cierre de más',
    fr: '{count} parenthèse(s) fermante(s) en trop',
    de: '{count} schließende Klammer(n) zu viel',
  },
  'unclosed-brackets': {
    en: '{count} unclosed brackets [',
    bg: 'незатворени квадратни скоби „[“: {count}',
    es: '{count} corchetes [ sin cerrar',
    fr: '{count} crochet(s) [ non fermé(s)',
    de: '{count} nicht geschlossene eckige Klammer(n) [',
  },
  'extra-brackets': {
    en: '{count} extra closing brackets ]',
    bg: 'излишни затварящи квадратни скоби „]“: {count}',
    es: '{count} corchetes ] de cierre de más',
    fr: '{count} crochet(s) ] fermant(s) en trop',
    de: '{count} schließende eckige Klammer(n) ] zu viel',
  },
  'unclosed-blocks': {
    en: '{count} unclosed block{s} — missing "{closer}"',
    bg: 'незатворени блокове: {count} — липсва „{closer}“',
    es: '{count} bloque(s) sin cerrar: falta «{closer}»',
    fr: '{count} bloc(s) non fermé(s) — « {closer} » manquant',
    de: '{count} offene(r) Block/Blöcke – „{closer}“ fehlt',
  },
  'extra-block-closers': {
    en: '{count} extra "{closer}" — too many block closers',
    bg: 'излишни „{closer}“: {count} — твърде много затваряния на блок',
    es: '{count} «{closer}» de más: demasiados cierres de bloque',
    fr: '{count} « {closer} » en trop — trop de fermetures de bloc',
    de: '{count} „{closer}“ zu viel – zu viele Blockenden',
  },
  'threw-list': {
    en: 'the program threw a list',
    bg: 'програмата хвърли списък',
    es: 'el programa lanzó una lista',
    fr: 'le programme a lancé une liste',
    de: 'das Programm hat eine Liste geworfen',
  },
  'threw-tome': {
    en: 'the program threw a tome',
    bg: 'програмата хвърли речник',
    es: 'el programa lanzó un diccionario',
    fr: 'le programme a lancé un dictionnaire',
    de: 'das Programm hat ein Wörterbuch geworfen',
  },
  'threw-function': {
    en: 'the program threw a function',
    bg: 'програмата хвърли функция',
    es: 'el programa lanzó una función',
    fr: 'le programme a lancé une fonction',
    de: 'das Programm hat eine Funktion geworfen',
  },
  'threw-empty': {
    en: 'the program threw an empty text',
    bg: 'програмата хвърли празен текст',
    es: 'el programa lanzó un texto vacío',
    fr: 'le programme a lancé un texte vide',
    de: 'das Programm hat einen leeren Text geworfen',
  },
  'too-deep': {
    en: 'too many calls inside each other: a function probably calls itself without end',
    bg: 'твърде много извиквания едно в друго: някоя функция вероятно извиква себе си безкрайно',
    es: 'demasiadas llamadas unas dentro de otras: probablemente una función se llama a sí misma sin fin',
    fr: 'trop d’appels les uns dans les autres : une fonction s’appelle sans doute elle-même sans fin',
    de: 'zu viele Aufrufe ineinander: Wahrscheinlich ruft sich eine Funktion endlos selbst auf',
  },
};

const LINE_PREFIX: Record<MessageLang, string> = {
  en: 'line {n}: ',
  bg: 'ред {n}: ',
  es: 'línea {n}: ',
  fr: 'ligne {n} : ',
  de: 'Zeile {n}: ',
};

/** how the self-hosted and reference compilers name tokens (`KW:else`, `NL:`, `EOF:null`) */
function tokenWord(token: string): string {
  const m = /^(?:KW|ID|IDENT|NAME|OP|PUNCT|SYM):(.*)$/.exec(token);
  if (m) return m[1];
  if (/^NL:/.test(token)) return '⏎';
  if (/^EOF:/.test(token)) return '⟂';
  return token.replace(/^[A-Z]+:/, '');
}

interface Recognizer {
  re: RegExp;
  id: MessageId | ((m: RegExpExecArray) => MessageId);
  args?: (m: RegExpExecArray) => MessageArgs;
}

const LOOP_WORDS = new Set(['break', 'continue']);

const RECOGNIZERS: Recognizer[] = [
  { re: /^(?:native: )?unknown function '?([^\s'(]+)'?(?:\(\))?$/, id: 'unknown-function', args: (m) => ({ fn: m[1] }) },
  { re: /^(\S+): expected (\d+) args?, got (\d+)$/, id: 'wrong-arg-count', args: (m) => ({ fn: m[1], want: m[2], got: m[3] }) },
  { re: /^Function '([^']+)' expects (\d+) args?, got (\d+)$/, id: 'wrong-arg-count', args: (m) => ({ fn: m[1], want: m[2], got: m[3] }) },
  { re: /^(?:bootstrap: )?unexpected EOF(?::.*)?$/, id: 'missing-end' },
  {
    re: /^(?:bootstrap: )?unexpected (?:KW|ID|OP|PUNCT|SYM):(\S+)$/,
    id: (m) => (m[1] === 'else' ? 'unexpected-else' : m[1] === 'end' ? 'unexpected-end' : 'unexpected-word'),
    args: (m) => ({ word: m[1] }),
  },
  { re: /^(?:bootstrap: )?expected (\S+), got NL:?\s*$/, id: 'expected-before-eol', args: (m) => ({ want: m[1] }) },
  { re: /^(?:bootstrap: )?expected (\S+), got EOF(?::.*)?$/, id: 'expected-before-eol', args: (m) => ({ want: m[1] }) },
  { re: /^(?:bootstrap: )?expected (\S+), got (\S+)$/, id: 'expected-token', args: (m) => ({ want: m[1], got: tokenWord(m[2]) }) },
  { re: /^(\w+) outside of a loop$/, id: 'outside-loop', args: (m) => ({ word: LOOP_WORDS.has(m[1]) ? m[1] : m[1] }) },
  { re: /^joining lists with \+ needs use "([^"]+)"$/, id: 'list-join-needs-library', args: (m) => ({ path: m[1] }) },
  { re: /^(?:divide by zero|division by zero|Division by zero|integer divide by zero)$/i, id: 'divide-by-zero' },
  { re: /^Undefined variable: '([^']+)'$/, id: 'undefined-variable', args: (m) => ({ name: m[1] }) },
  { re: /^(\S+) is read before it is set inside (\S+); setting it there makes it a local, so the top-level \S+ is never changed$/, id: 'local-shadows-top-level', args: (m) => ({ name: m[1], fn: m[2] }) },
  { re: /^float arithmetic on (.+): the compiler only knows a value is a float when it comes from a float literal or a float builtin such as i2f$/, id: 'untyped-float-math', args: (m) => ({ detail: m[1], fn: 'i2f' }) },
  { re: /^Cannot reassign fixed variable '([^']+)'$/, id: 'fixed-variable', args: (m) => ({ name: m[1] }) },
  { re: /^Unterminated string starting on line (\d+)\.$/, id: 'unterminated-string', args: (m) => ({ line: m[1] }) },
  { re: /^(\d+) unclosed parenthesis$/, id: 'unclosed-parens', args: (m) => ({ count: m[1] }) },
  { re: /^(\d+) extra closing parens$/, id: 'extra-parens', args: (m) => ({ count: m[1] }) },
  { re: /^(\d+) unclosed brackets \[$/, id: 'unclosed-brackets', args: (m) => ({ count: m[1] }) },
  { re: /^(\d+) extra closing brackets \]$/, id: 'extra-brackets', args: (m) => ({ count: m[1] }) },
  { re: /^(\d+) unclosed blocks? — missing "([^"]+)"$/, id: 'unclosed-blocks', args: (m) => ({ count: m[1], closer: m[2] }) },
  { re: /^(\d+) extra "([^"]+)" — too many block closers$/, id: 'extra-block-closers', args: (m) => ({ count: m[1], closer: m[2] }) },
  // an uncaught `throw` of something that is no text (thrownText in seed-vm.mjs)
  { re: /^the program threw a list$/, id: 'threw-list' },
  { re: /^the program threw a tome$/, id: 'threw-tome' },
  { re: /^the program threw a function$/, id: 'threw-function' },
  { re: /^the program threw an empty text$/, id: 'threw-empty' },
  // the virtual machines and native programs; the interpreters say what JavaScript says
  { re: /^too many calls inside each other: a function probably calls itself without end$/, id: 'too-deep' },
  { re: /^(?:Maximum call stack size exceeded\.?|too much recursion)$/, id: 'too-deep' },
];

const NOT_COMPILED = /^the self-hosted sdev compiler cannot compile this yet: ([\s\S]*)$/;
const LINE_HEAD = /^(?:(?:\[sdev v2\] )?line (\d+): |\[line (\d+)(?:, col \d+)?\] )/;

export interface DescribedError {
  id: MessageId;
  args: MessageArgs;
  /** a message nested inside this one (`not-compiled` wraps the compiler's reason) */
  inner?: DescribedError | null;
  /** the line the message itself named, if it started with `line N:` */
  line?: number;
}

/** give a known English message its id and arguments; null when the catalogue does not know it */
export function describeError(message: string): DescribedError | null {
  let text = message.trim();
  let line: number | undefined;
  const head = LINE_HEAD.exec(text);
  if (head) {
    line = Number(head[1] ?? head[2]) || undefined;
    text = text.slice(head[0].length);
  }
  const wrapped = NOT_COMPILED.exec(text);
  if (wrapped) {
    const detail = wrapped[1].replace(LINE_HEAD, '').trim();
    const inner = describeError(detail);
    // a reason we can explain is the whole message; the wrapper only says "not yet"
    if (inner) return { ...inner, line: line ?? inner.line };
    return { id: 'not-compiled', args: { detail }, inner: null, line };
  }
  for (const r of RECOGNIZERS) {
    const m = r.re.exec(text);
    if (!m) continue;
    const id = typeof r.id === 'function' ? r.id(m) : r.id;
    return { id, args: r.args ? r.args(m) : {}, line };
  }
  return null;
}

/** one message in English, Bulgarian, Spanish, French and German; `{0}`, `{1}` … are its varying parts */
export type MessageRow = readonly [en: string, bg: string, es: string, fr: string, de: string];

const ROW_LANGS: MessageLang[] = ['en', 'bg', 'es', 'fr', 'de'];
const ROWS: { re: RegExp; weight: number; order: number[]; row: MessageRow }[] = [];

/**
 * Add a table of messages that are recognised by their English text. Large
 * tables register themselves when they are imported (`extended-messages.ts`),
 * so start-up carries only the catalogue above.
 */
export function registerMessages(rows: readonly MessageRow[]): void {
  for (const row of rows) {
    const order: number[] = [];
    const pattern = row[0].split(/\{(\d)\}/).map((part, i) => {
      if (i % 2 === 0) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const seen = order.indexOf(Number(part));
      if (seen >= 0) return `\\${seen + 1}`;
      order.push(Number(part));
      return '([\\s\\S]+?)';
    }).join('');
    ROWS.push({ re: new RegExp(`^${pattern}$`), weight: row[0].replace(/\{\d\}/g, '').length, order, row });
  }
}

/** the registered row a message was made from (the one with the most fixed text), put in `lang` */
function renderRow(text: string, lang: MessageLang, dialect: MessageDialect | null | undefined): string | null {
  let best: { weight: number; text: string } | null = null;
  for (const r of ROWS) {
    if (best && best.weight >= r.weight) continue;
    const m = r.re.exec(text);
    if (!m) continue;
    const args: Record<string, string> = {};
    r.order.forEach((n, i) => { args[n] = m[i + 1]; });
    best = {
      weight: r.weight,
      text: r.row[ROW_LANGS.indexOf(lang)].replace(/\{(?:kw:([a-z]+)|(\d))\}/g, (_all, kw: string, n: string) => (kw ? dialectWord(dialect, kw) : args[n] ?? '')),
    };
  }
  return best?.text ?? null;
}

/** ways to find the row of a message that shows its code in another spelling (classic programs) */
type Rewording = (message: string, render: (text: string, names: Record<string, string>) => string | null) => string | null;
const rewordings: Rewording[] = [];
export const registerRewording = (r: Rewording): void => { rewordings.push(r); };

/** the dialect's spelling of a canonical word (keyword or built-in), or the word itself */
export function dialectWord(dialect: MessageDialect | null | undefined, word: string): string {
  const w = dialect?.names?.[word];
  return w && w.trim() ? w : word;
}

export function isMessageLang(value: unknown): value is MessageLang {
  return typeof value === 'string' && (MESSAGE_LANGS as readonly string[]).includes(value);
}

/** render a catalogue message in a language, with keywords spelled the dialect's way */
export function renderMessage(
  id: MessageId,
  args: MessageArgs = {},
  opts: { lang?: MessageLang; dialect?: MessageDialect | null } = {},
): string {
  const lang = opts.lang ?? 'en';
  const template = CATALOG[id][lang] ?? CATALOG[id].en;
  return template.replace(/\{(kw|word):?([A-Za-z_]*)\}|\{([A-Za-z_]+)\}/g, (_all, kind: string, key: string, plain: string) => {
    if (kind === 'kw') return dialectWord(opts.dialect, key);
    if (kind === 'word') return dialectWord(opts.dialect, String(args[key] ?? ''));
    return String(args[plain] ?? '');
  });
}

/** the English message a tool reports for a catalogue id (what the linter emits) */
export function catalogMessage(id: MessageId, args: MessageArgs = {}): string {
  return renderMessage(id, args, { lang: 'en' });
}

export interface LocalizeOptions {
  lang?: MessageLang;
  dialect?: MessageDialect | null;
  /** the line to name, in the author's file (added when the message has none) */
  line?: number | null;
  /**
   * The source the line numbers count in, to find the line of a message about
   * a function when the compiler did not name one; `lineOffset` lines at its
   * top (a dialect prelude) are not the author's.
   */
  source?: string;
  lineOffset?: number;
}

/** the first line that calls `fn` (`fn(` or `fn arg`), skipping definitions and the prelude */
function findCallLine(source: string, fn: string, offset: number): number | null {
  const esc = fn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const call = new RegExp(`(^|[^\\p{L}\\p{N}_])${esc}\\s*\\(`, 'u');
  const lines = source.split('\n');
  for (let i = offset; i < lines.length; i++) {
    const code = lines[i].replace(/(^|\s)(#|\/\/).*$/, '');
    if (call.test(code) && !/^\s*(to|conjure|fn|def|function)\s/.test(code)) return i + 1 - offset;
  }
  return null;
}

/**
 * A run or lint message in the reader's language and dialect. Unknown messages
 * come back as they are (with the line prefix in the reader's language).
 */
export function localizeError(message: string, opts: LocalizeOptions = {}): string {
  const lang = opts.lang ?? 'en';
  const described = describeError(message);
  let line = opts.line ?? described?.line ?? null;
  // the end of the file is not a line anyone can look at
  if (described?.id === 'missing-end') line = null;
  if (!line && described && opts.source && typeof described.args.fn === 'string') {
    line = findCallLine(opts.source, described.args.fn, opts.lineOffset ?? 0);
  }
  const prefix = line && line > 0 ? LINE_PREFIX[lang].replace('{n}', String(line)) : '';
  if (!described) {
    const head = LINE_HEAD.exec(message);
    const bare = message.replace(LINE_HEAD, '');
    let known = renderRow(bare, lang, opts.dialect);
    if (known === null && lang !== 'en') known = rewordings.reduce<string | null>((found, r) => found ?? r(bare, (text, names) => renderRow(text, lang, { names })), null);
    if (known === null) return prefix + bare;
    const named = head ? Number(head[1] ?? head[2]) : 0;
    return (prefix || (named ? LINE_PREFIX[lang].replace('{n}', String(named)) : '')) + known;
  }
  return prefix + renderMessage(described.id, described.args, opts);
}

/**
 * Which language errors are shown in: the dialect's own language when it is
 * one of ours (a Сдев file gets Bulgarian), otherwise the site or terminal
 * language, otherwise English.
 */
export function chooseMessageLanguage(opts: {
  dialect?: MessageDialect | null;
  /** the site or terminal language; used when the dialect names no language of ours */
  preferred?: string | null;
  /** asked for by name (`sdev run --messages de`): always wins */
  explicit?: string | null;
}): MessageLang {
  const norm = (v: string | null | undefined) => v?.toLowerCase().replace(/[-_.].*$/, '');
  const explicit = norm(opts.explicit);
  if (isMessageLang(explicit)) return explicit;
  const first = norm(opts.dialect?.meta?.languages?.find((l) => l && !/^en\b/i.test(l)));
  if (isMessageLang(first)) return first;
  const pref = norm(opts.preferred);
  if (isMessageLang(pref)) return pref;
  return 'en';
}

/** whether run errors should be re-worded at all: plain English canonical sdev keeps the tools' own words */
export function wantsLocalizedErrors(lang: MessageLang, dialect: MessageDialect | null | undefined): boolean {
  return lang !== 'en' || Boolean(dialect);
}

/** the line in the author's file: compiler lines count the dialect prelude in front of it */
export function authorLine(compiledLine: number | null | undefined, preludeLines: number): number | null {
  if (!compiledLine || compiledLine < 1) return null;
  const line = compiledLine - preludeLines;
  return line >= 1 ? line : null;
}

export const MESSAGE_IDS = Object.keys(CATALOG) as MessageId[];

/** a message's raw template (placeholders unfilled), for checks and translators */
export function messageTemplate(id: MessageId, lang: MessageLang): string {
  return CATALOG[id][lang];
}
