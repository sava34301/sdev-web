#!/usr/bin/env python3
"""
╔═══════════════════════════════════════════════════════════════════════════════╗
║                          SDEV PROGRAMMING LANGUAGE                             ║
║                        A Unique, Expressive Language                           ║
╠═══════════════════════════════════════════════════════════════════════════════╣
║  Usage:                                                                        ║
║    python sdev-interpreter.py [file.sdev]  - Run a file                       ║
║    python sdev-interpreter.py              - Start interactive REPL           ║
║                                                                                ║
║  Library Usage:                                                                ║
║    from sdev_interpreter import execute, Interpreter                          ║
║    result = execute('speak("Hello, World!")')                                 ║
╚═══════════════════════════════════════════════════════════════════════════════╝
"""

import sys
import os
import re
import math
import random
import json
import urllib.request
import urllib.error
from enum import Enum, auto
from dataclasses import dataclass, field
from typing import List, Dict, Any, Optional, Callable, Union, Tuple
from abc import ABC, abstractmethod

__version__ = "1.0.0"
__author__ = "sdev Team"

# ============= Token Types =============

class TokenType(Enum):
    NUMBER = auto()
    STRING = auto()
    IDENTIFIER = auto()
    
    # Keywords
    FORGE = auto()       # variable declaration
    CONJURE = auto()     # function declaration
    PONDER = auto()      # if statement
    OTHERWISE = auto()   # else
    CYCLE = auto()       # while loop
    WITHIN = auto()      # for-in loop
    ITERATE = auto()     # for-each loop: iterate x through xs
    THROUGH = auto()     # for-each keyword / membership operator
    YIELD = auto()       # return
    YEET = auto()        # break
    SKIP = auto()        # continue
    YEP = auto()         # true
    NOPE = auto()        # false
    VOID = auto()        # null
    BE = auto()          # assignment operator
    SUMMON = auto()      # import from gist
    ATTEMPT = auto()     # try
    RESCUE = auto()      # catch
    
    # OOP Keywords
    ESSENCE = auto()     # class declaration
    EXTEND = auto()      # inheritance
    SELF = auto()        # this reference
    SUPER = auto()       # parent reference
    NEW = auto()         # instantiation
    STATIC = auto()      # static method
    PRIVATE = auto()     # private member
    
    # Async Keywords
    AWAIT = auto()       # await
    ASYNC = auto()       # async function
    SPAWN = auto()       # spawn parallel task
    
    # Operators
    PLUS = auto()
    MINUS = auto()
    STAR = auto()
    SLASH = auto()
    PERCENT = auto()
    CARET = auto()
    SHL = auto()
    SHR = auto()
    
    # Comparison
    EQUALS = auto()
    DIFFERS = auto()
    LESS = auto()
    MORE = auto()
    ATMOST = auto()
    ATLEAST = auto()
    
    # Logical
    ALSO = auto()        # and
    EITHER = auto()      # or
    ISNT = auto()        # not
    
    # Delimiters
    LPAREN = auto()
    RPAREN = auto()
    LBRACKET = auto()
    RBRACKET = auto()
    LBRACE = auto()
    RBRACE = auto()
    COMMA = auto()
    ARROW = auto()
    FATARROW = auto()
    PIPE = auto()
    DOUBLE_COLON = auto()
    DOUBLE_SEMI = auto()
    COLON = auto()
    DOT = auto()
    TILDE = auto()
    AT = auto()
    
    EOF = auto()

KEYWORDS = {
    'forge': TokenType.FORGE,
    'conjure': TokenType.CONJURE,
    'ponder': TokenType.PONDER,
    'otherwise': TokenType.OTHERWISE,
    'cycle': TokenType.CYCLE,
    'within': TokenType.WITHIN,
    'iterate': TokenType.ITERATE,
    'through': TokenType.THROUGH,
    'yield': TokenType.YIELD,
    'yeet': TokenType.YEET,
    'skip': TokenType.SKIP,
    'yep': TokenType.YEP,
    'nope': TokenType.NOPE,
    'void': TokenType.VOID,
    'be': TokenType.BE,
    'also': TokenType.ALSO,
    'either': TokenType.EITHER,
    'isnt': TokenType.ISNT,
    'equals': TokenType.EQUALS,
    'differs': TokenType.DIFFERS,
    'summon': TokenType.SUMMON,
    'attempt': TokenType.ATTEMPT,
    'rescue': TokenType.RESCUE,
    # OOP
    'essence': TokenType.ESSENCE,
    'extend': TokenType.EXTEND,
    'self': TokenType.SELF,
    'super': TokenType.SUPER,
    'new': TokenType.NEW,
    'static': TokenType.STATIC,
    'private': TokenType.PRIVATE,
    # Async
    'await': TokenType.AWAIT,
    'async': TokenType.ASYNC,
    'spawn': TokenType.SPAWN,
}

# ============= Token =============

@dataclass
class Token:
    type: TokenType
    value: str
    line: int
    column: int

# ============= Errors =============

class SdevError(Exception):
    """Base error for sdev interpreter"""
    def __init__(self, message: str, line: int = 0, column: int = 0):
        self.line = line
        self.column = column
        loc = f"[line {line}]" if column == 0 else f"[line {line}, col {column}]"
        super().__init__(f"{loc} {message}")

class SdevRaise(SdevError):
    """A value thrown by `hurl` — `rescue e` binds the value itself (parity with SdevRaise in TS)."""
    def __init__(self, value: Any, message: str, line: int = 0):
        Exception.__init__(self, message)
        self.line = line
        self.column = 0
        self.value = value

class ReturnException(Exception):
    """Used to implement return statements"""
    def __init__(self, value: Any):
        self.value = value

class BreakException(Exception):
    """Used to implement break statements"""
    pass

class ContinueException(Exception):
    """Used to implement continue statements"""
    pass

# ============================================================
# Built-in language translator (parity with sdev-interpreter.js)
# 25 supported languages. Synchronous, deterministic, no network.
# ============================================================

KEYWORD_TABLES = {
  "Spanish": {
    "forjar": "forge", "ser": "be", "conjurar": "conjure", "rendir": "yield",
    "ponderar": "ponder", "sino": "otherwise", "ciclo": "cycle", "iterar": "iterate",
    "través": "through", "por": "through", "dentro": "within", "lanzar": "yeet",
    "saltar": "skip", "hablar": "speak", "mostrar": "speak", "decir": "speak",
    "esencia": "essence", "extender": "extend", "propio": "self", "padre": "super",
    "nuevo": "new", "intento": "attempt", "intentar": "attempt", "rescatar": "rescue",
    "también": "also", "cualquiera": "either", "o": "either",
    "no_es": "isnt", "igual": "equals", "difiere": "differs", "sí": "yep",
    "no": "nope", "vacío": "void", "invocar": "summon", "asíncrono": "async",
    "esperar": "await", "generar": "spawn", "verdadero": "yep", "falso": "nope",
    "nulo": "void", "clase": "essence", "retornar": "yield", "devolver": "yield",
    "mientras": "cycle", "para": "iterate", "si": "ponder",
    "romper": "yeet", "continuar": "skip", "y": "also", "importar": "summon",
    "función": "conjure", "crear": "new",
  },
  "French": {
    "forger": "forge", "être": "be", "est": "be", "évoquer": "conjure",
    "rendre": "yield", "retourner": "yield", "réfléchir": "ponder", "si": "ponder",
    "sinon": "otherwise", "boucle": "cycle", "tantque": "cycle", "itérer": "iterate",
    "pour": "iterate", "à_travers": "through", "dans": "within", "jeter": "yeet",
    "sauter": "skip", "parler": "speak", "dire": "speak", "afficher": "speak",
    "classe": "essence", "étendre": "extend", "soi": "self",
    "parent": "super", "nouveau": "new", "essayer": "attempt", "tenter": "attempt",
    "secourir": "rescue", "attraper": "rescue", "aussi": "also", "et": "also",
    "soit": "either", "ou": "either", "nest_pas": "isnt", "pas": "isnt",
    "égal": "equals", "diffère": "differs", "oui": "yep", "vrai": "yep",
    "non": "nope", "faux": "nope", "vide": "void", "nul": "void",
    "invoquer": "summon", "importer": "summon", "asynchrone": "async",
    "attendre": "await", "engendrer": "spawn", "fonction": "conjure", "créer": "new",
  },
  "German": {
    "schmieden": "forge", "erstellen": "forge", "sein": "be", "ist": "be",
    "beschwören": "conjure", "funktion": "conjure", "ergeben": "yield",
    "zurückgeben": "yield", "überlegen": "ponder", "wenn": "ponder",
    "sonst": "otherwise", "ansonsten": "otherwise", "schleife": "cycle",
    "solange": "cycle", "iterieren": "iterate", "für": "iterate",
    "durch": "through", "innerhalb": "within",
    "werfen": "yeet", "überspringen": "skip", "sprechen": "speak",
    "sagen": "speak", "ausgeben": "speak", "zeigen": "speak",
    "wesen": "essence", "klasse": "essence", "erweitern": "extend",
    "selbst": "self", "eltern": "super", "neu": "new",
    "versuch": "attempt", "versuchen": "attempt", "retten": "rescue",
    "fangen": "rescue", "auch": "also", "und": "also", "oder": "either",
    "nicht": "isnt", "gleich": "equals", "unterscheidet": "differs",
    "ja": "yep", "wahr": "yep", "nein": "nope", "falsch": "nope",
    "leer": "void", "null": "void", "herbeirufen": "summon",
    "importieren": "summon", "asynchron": "async", "warten": "await",
    "erzeugen": "spawn",
  },
  "Portuguese": {
    "forjar": "forge", "criar": "forge", "ser": "be", "é": "be",
    "conjurar": "conjure", "função": "conjure", "render": "yield",
    "retornar": "yield", "devolver": "yield", "ponderar": "ponder",
    "se": "ponder", "senão": "otherwise", "ciclo": "cycle",
    "enquanto": "cycle", "iterar": "iterate", "para": "iterate",
    "através": "through", "dentro": "within", "em": "within",
    "lançar": "yeet", "pular": "skip", "falar": "speak",
    "mostrar": "speak", "exibir": "speak", "dizer": "speak",
    "essência": "essence", "classe": "essence", "estender": "extend",
    "próprio": "self", "pai": "super", "novo": "new",
    "tentar": "attempt", "resgatar": "rescue", "capturar": "rescue",
    "também": "also", "e": "also", "ou": "either", "não_é": "isnt",
    "igual": "equals", "difere": "differs", "sim": "yep",
    "verdadeiro": "yep", "não": "nope", "falso": "nope",
    "vazio": "void", "nulo": "void", "invocar": "summon",
    "importar": "summon", "assíncrono": "async", "aguardar": "await",
    "gerar": "spawn",
  },
  "Italian": {
    "forgiare": "forge", "creare": "forge", "essere": "be", "è": "be",
    "evocare": "conjure", "funzione": "conjure", "cedere": "yield",
    "restituire": "yield", "ritornare": "yield", "ponderare": "ponder",
    "se": "ponder", "altrimenti": "otherwise", "ciclo": "cycle",
    "mentre": "cycle", "iterare": "iterate", "per": "iterate",
    "attraverso": "through", "dentro": "within", "in": "within",
    "lanciare": "yeet", "saltare": "skip", "parlare": "speak",
    "mostrare": "speak", "dire": "speak", "stampare": "speak",
    "essenza": "essence", "classe": "essence", "estendere": "extend",
    "sé": "self", "genitore": "super", "nuovo": "new",
    "tentare": "attempt", "provare": "attempt", "salvare": "rescue",
    "catturare": "rescue", "anche": "also", "e": "also",
    "oppure": "either", "o": "either", "non_è": "isnt",
    "uguale": "equals", "diverso": "differs", "sì": "yep",
    "vero": "yep", "no": "nope", "falso": "nope", "vuoto": "void",
    "nullo": "void", "invocare": "summon", "importare": "summon",
    "asincrono": "async", "attendere": "await", "generare": "spawn",
  },
  "Dutch": {
    "smeden": "forge", "maken": "forge", "zijn": "be", "is": "be",
    "oproepen": "conjure", "functie": "conjure", "opleveren": "yield",
    "teruggeven": "yield", "overdenken": "ponder", "als": "ponder",
    "anders": "otherwise", "lus": "cycle", "zolang": "cycle",
    "itereren": "iterate", "voor": "iterate", "door": "through",
    "binnen": "within", "in": "within", "gooien": "yeet",
    "overslaan": "skip", "spreken": "speak", "zeggen": "speak",
    "tonen": "speak", "wezen": "essence", "klasse": "essence",
    "uitbreiden": "extend", "zelf": "self", "ouder": "super",
    "nieuw": "new", "proberen": "attempt", "redden": "rescue",
    "vangen": "rescue", "ook": "also", "en": "also", "of": "either",
    "niet": "isnt", "gelijk": "equals", "verschilt": "differs",
    "ja": "yep", "waar": "yep", "nee": "nope", "onwaar": "nope",
    "leeg": "void", "nul": "void", "aanroepen": "summon",
    "importeren": "summon", "asynchroon": "async", "wachten": "await",
    "voortbrengen": "spawn",
  },
  "Russian": {
    "ковать": "forge", "создать": "forge", "быть": "be", "есть": "be",
    "вызвать": "conjure", "функция": "conjure", "вернуть": "yield",
    "обдумать": "ponder", "если": "ponder", "иначе": "otherwise",
    "цикл": "cycle", "пока": "cycle", "перебрать": "iterate",
    "для": "iterate", "через": "through", "внутри": "within",
    "в": "within", "бросить": "yeet", "пропустить": "skip",
    "сказать": "speak", "говорить": "speak", "показать": "speak",
    "вывести": "speak", "печать": "speak",
    "сущность": "essence", "класс": "essence", "расширить": "extend",
    "себя": "self", "предок": "super", "родитель": "super",
    "новый": "new", "попытка": "attempt", "попробовать": "attempt",
    "спасти": "rescue", "поймать": "rescue", "также": "also",
    "и": "also", "или": "either", "не": "isnt",
    "равно": "equals", "отличается": "differs", "да": "yep",
    "истина": "yep", "нет": "nope", "ложь": "nope",
    "пусто": "void", "ничто": "void", "призвать": "summon",
    "импорт": "summon", "асинхронный": "async", "ждать": "await",
    "породить": "spawn",
  },
  "Chinese": {
    "铸造": "forge", "创建": "forge", "是": "be", "赋值": "be",
    "召唤": "conjure", "函数": "conjure", "产出": "yield",
    "返回": "yield", "思考": "ponder", "如果": "ponder",
    "否则": "otherwise", "循环": "cycle", "当": "cycle",
    "遍历": "iterate", "为": "iterate", "通过": "through",
    "在内": "within", "在": "within", "抛出": "yeet",
    "跳过": "skip", "说": "speak", "输出": "speak",
    "打印": "speak", "显示": "speak",
    "本质": "essence", "类": "essence", "扩展": "extend",
    "自己": "self", "父类": "super", "新": "new",
    "尝试": "attempt", "拯救": "rescue", "捕获": "rescue",
    "并且": "also", "和": "also", "或者": "either", "或": "either",
    "不是": "isnt", "等于": "equals", "不同": "differs",
    "是的": "yep", "真": "yep", "不": "nope", "假": "nope",
    "空": "void", "无": "void", "导入": "summon",
    "异步": "async", "等待": "await", "生成": "spawn",
  },
  "Japanese": {
    "鍛造": "forge", "作成": "forge", "である": "be", "は": "be",
    "召喚": "conjure", "関数": "conjure", "返す": "yield",
    "考える": "ponder", "もし": "ponder", "それ以外": "otherwise",
    "ループ": "cycle", "間": "cycle", "反復": "iterate",
    "繰り返す": "iterate", "通して": "through", "の中で": "within",
    "投げる": "yeet", "スキップ": "skip", "言う": "speak",
    "表示": "speak", "出力": "speak", "印刷": "speak",
    "本質": "essence", "クラス": "essence", "拡張": "extend",
    "自分": "self", "親": "super", "新しい": "new",
    "試す": "attempt", "救出": "rescue", "また": "also",
    "かつ": "also", "または": "either", "ではない": "isnt",
    "等しい": "equals", "異なる": "differs", "はい": "yep",
    "真": "yep", "いいえ": "nope", "偽": "nope",
    "空": "void", "インポート": "summon", "非同期": "async",
    "待つ": "await", "生成": "spawn",
  },
  "Korean": {
    "단조": "forge", "만들다": "forge", "이다": "be",
    "소환": "conjure", "함수": "conjure", "반환": "yield",
    "돌려주다": "yield", "생각": "ponder", "만약": "ponder",
    "아니면": "otherwise", "순환": "cycle", "동안": "cycle",
    "반복": "iterate", "위해": "iterate", "통해": "through",
    "안에서": "within", "던지다": "yeet", "건너뛰기": "skip",
    "말하다": "speak", "출력": "speak", "보여주다": "speak",
    "본질": "essence", "클래스": "essence", "확장": "extend",
    "자신": "self", "부모": "super", "새": "new", "새로운": "new",
    "시도": "attempt", "구출": "rescue", "그리고": "also",
    "또는": "either", "아니다": "isnt", "같다": "equals",
    "다르다": "differs", "예": "yep", "참": "yep",
    "아니오": "nope", "거짓": "nope", "비어있다": "void",
    "가져오기": "summon", "비동기": "async", "기다리다": "await",
    "생성": "spawn",
  },
  "Arabic": {
    "صنع": "forge", "إنشاء": "forge", "يكون": "be", "هو": "be",
    "استدعاء": "conjure", "دالة": "conjure", "إرجاع": "yield",
    "رد": "yield", "تأمل": "ponder", "إذا": "ponder",
    "وإلا": "otherwise", "خلاف": "otherwise", "حلقة": "cycle",
    "طالما": "cycle", "تكرار": "iterate", "لكل": "iterate",
    "عبر": "through", "خلال": "through", "داخل": "within",
    "في": "within", "رمي": "yeet", "تخطي": "skip",
    "قل": "speak", "تحدث": "speak", "اطبع": "speak", "اعرض": "speak",
    "جوهر": "essence", "فئة": "essence", "صنف": "essence",
    "توسيع": "extend", "ذات": "self", "نفس": "self",
    "أب": "super", "جديد": "new", "محاولة": "attempt",
    "حاول": "attempt", "إنقاذ": "rescue", "التقاط": "rescue",
    "أيضا": "also", "و": "also", "أو": "either",
    "ليس": "isnt", "يساوي": "equals", "يختلف": "differs",
    "نعم": "yep", "صحيح": "yep", "لا": "nope", "خطأ": "nope",
    "فارغ": "void", "عدم": "void", "استيراد": "summon",
    "غير_متزامن": "async", "انتظار": "await", "توليد": "spawn",
  },
  "Hindi": {
    "गढ़ना": "forge", "बनाना": "forge", "होना": "be", "है": "be",
    "बुलाना": "conjure", "फलन": "conjure", "कार्य": "conjure",
    "लौटाना": "yield", "वापसी": "yield", "सोचना": "ponder",
    "अगर": "ponder", "यदि": "ponder", "वरना": "otherwise",
    "अन्यथा": "otherwise", "चक्र": "cycle", "जबतक": "cycle",
    "दोहराना": "iterate", "हेतु": "iterate", "द्वारा": "through",
    "अंदर": "within", "में": "within", "फेंकना": "yeet",
    "छोड़ना": "skip", "बोलना": "speak", "दिखाना": "speak",
    "छापना": "speak", "सार": "essence", "वर्ग": "essence",
    "विस्तार": "extend", "स्वयं": "self", "अभिभावक": "super",
    "नया": "new", "प्रयास": "attempt", "कोशिश": "attempt",
    "बचाना": "rescue", "पकड़ना": "rescue", "भी": "also",
    "और": "also", "या": "either", "नहीं": "isnt",
    "बराबर": "equals", "भिन्न": "differs", "हां": "yep",
    "सत्य": "yep", "असत्य": "nope",
    "रिक्त": "void", "शून्य": "void", "आयात": "summon",
    "असमकालिक": "async", "प्रतीक्षा": "await", "उत्पन्न": "spawn",
  },
  "Turkish": {
    "dövmek": "forge", "oluştur": "forge", "olmak": "be", "olsun": "be",
    "çağır": "conjure", "fonksiyon": "conjure", "işlev": "conjure",
    "döndür": "yield", "ver": "yield", "düşün": "ponder",
    "eğer": "ponder", "yoksa": "otherwise", "değilse": "otherwise",
    "döngü": "cycle", "iken": "cycle", "tekrarla": "iterate",
    "için": "iterate", "boyunca": "through", "içinde": "within",
    "at": "yeet", "atla": "skip", "söyle": "speak", "göster": "speak",
    "yazdır": "speak", "öz": "essence", "sınıf": "essence",
    "genişlet": "extend", "kendi": "self", "üst": "super",
    "yeni": "new", "dene": "attempt", "kurtar": "rescue",
    "yakala": "rescue", "da": "also", "ve": "also", "veya": "either",
    "değil": "isnt", "eşit": "equals", "farklı": "differs",
    "evet": "yep", "doğru": "yep", "hayır": "nope", "yanlış": "nope",
    "boş": "void", "çağırmak": "summon", "içeaktar": "summon",
    "eşzamansız": "async", "bekle": "await", "üret": "spawn",
  },
  "Polish": {
    "kuć": "forge", "utwórz": "forge", "być": "be", "jest": "be",
    "przywołaj": "summon", "funkcja": "conjure", "zwróć": "yield",
    "oddaj": "yield", "rozważ": "ponder", "jeśli": "ponder",
    "jeżeli": "ponder", "inaczej": "otherwise", "pętla": "cycle",
    "dopóki": "cycle", "iteruj": "iterate", "dla": "iterate",
    "przez": "through", "wewnątrz": "within", "w": "within",
    "rzuć": "yeet", "pomiń": "skip", "mów": "speak",
    "powiedz": "speak", "pokaż": "speak", "wypisz": "speak",
    "istota": "essence", "klasa": "essence", "rozszerz": "extend",
    "sam": "self", "rodzic": "super", "nowy": "new", "nowe": "new",
    "próbuj": "attempt", "spróbuj": "attempt", "ratuj": "rescue",
    "złap": "rescue", "też": "also", "i": "also", "lub": "either",
    "albo": "either", "nie": "isnt", "równe": "equals",
    "różni": "differs", "tak": "yep", "prawda": "yep",
    "fałsz": "nope", "pusty": "void",
    "importuj": "summon", "asynchroniczny": "async",
    "czekaj": "await", "stwórz": "spawn",
  },
  "Swedish": {
    "smida": "forge", "skapa": "forge", "vara": "be", "är": "be",
    "framkalla": "conjure", "funktion": "conjure", "ge": "yield",
    "returnera": "yield", "fundera": "ponder", "om": "ponder",
    "annars": "otherwise", "slinga": "cycle", "medan": "cycle",
    "iterera": "iterate", "för": "iterate", "genom": "through",
    "inom": "within", "i": "within", "kasta": "yeet",
    "hoppa": "skip", "tala": "speak", "visa": "speak",
    "skriv": "speak", "väsen": "essence", "klass": "essence",
    "utöka": "extend", "själv": "self", "förälder": "super",
    "ny": "new", "försök": "attempt", "rädda": "rescue",
    "fånga": "rescue", "också": "also", "och": "also",
    "eller": "either", "inte": "isnt", "lika": "equals",
    "skiljer": "differs", "ja": "yep", "sant": "yep",
    "nej": "nope", "falskt": "nope", "tom": "void",
    "åkalla": "summon", "importera": "summon", "asynkron": "async",
    "vänta": "await", "skapa_process": "spawn",
  },
  "Norwegian": {
    "smi": "forge", "lage": "forge", "være": "be", "er": "be",
    "fremkalle": "conjure", "funksjon": "conjure", "gi": "yield",
    "returnere": "yield", "tenke": "ponder", "hvis": "ponder",
    "ellers": "otherwise", "sløyfe": "cycle", "mens": "cycle",
    "iterere": "iterate", "for": "iterate", "gjennom": "through",
    "innen": "within", "i": "within", "kaste": "yeet",
    "hoppe": "skip", "snakke": "speak", "vise": "speak",
    "skriv": "speak", "vesen": "essence", "klasse": "essence",
    "utvide": "extend", "selv": "self", "forelder": "super",
    "ny": "new", "forsøk": "attempt", "redde": "rescue",
    "fange": "rescue", "også": "also", "og": "also",
    "eller": "either", "ikke": "isnt", "lik": "equals",
    "forskjellig": "differs", "ja": "yep", "sant": "yep",
    "nei": "nope", "usant": "nope", "tom": "void",
    "påkalle": "summon", "importere": "summon", "asynkron": "async",
    "vente": "await", "starte": "spawn",
  },
  "Danish": {
    "smede": "forge", "skabe": "forge", "være": "be", "er": "be",
    "fremkalde": "conjure", "funktion": "conjure", "give": "yield",
    "returnere": "yield", "overveje": "ponder", "hvis": "ponder",
    "ellers": "otherwise", "sløjfe": "cycle", "mens": "cycle",
    "iterere": "iterate", "for": "iterate", "igennem": "through",
    "inden": "within", "i": "within", "kaste": "yeet",
    "springe": "skip", "tale": "speak", "vise": "speak",
    "skriv": "speak", "væsen": "essence", "klasse": "essence",
    "udvide": "extend", "selv": "self", "forælder": "super",
    "ny": "new", "forsøg": "attempt", "redde": "rescue",
    "fange": "rescue", "også": "also", "og": "also",
    "eller": "either", "ikke": "isnt", "lig": "equals",
    "anderledes": "differs", "ja": "yep", "sand": "yep",
    "nej": "nope", "falsk": "nope", "tom": "void",
    "påkalde": "summon", "importere": "summon", "asynkron": "async",
    "vente": "await", "starte": "spawn",
  },
  "Finnish": {
    "takoa": "forge", "luoda": "forge", "olla": "be", "on": "be",
    "loitsia": "conjure", "funktio": "conjure", "tuottaa": "yield",
    "palauttaa": "yield", "pohtia": "ponder", "jos": "ponder",
    "muuten": "otherwise", "silmukka": "cycle", "kun": "cycle",
    "iteroida": "iterate", "jokaiselle": "iterate", "läpi": "through",
    "sisällä": "within", "kohdassa": "within", "heittää": "yeet",
    "ohittaa": "skip", "puhua": "speak", "näyttää": "speak",
    "tulostaa": "speak", "olemus": "essence", "luokka": "essence",
    "laajentaa": "extend", "itse": "self", "ylempi": "super",
    "uusi": "new", "yritä": "attempt", "pelasta": "rescue",
    "kiinni": "rescue", "myös": "also", "ja": "also",
    "tai": "either", "ei": "isnt", "yhtäsuuri": "equals",
    "eroaa": "differs", "kyllä": "yep", "tosi": "yep",
    "epätosi": "nope", "tyhjä": "void",
    "kutsu": "summon", "tuo": "summon", "asynkroninen": "async",
    "odota": "await", "synnytä": "spawn",
  },
  "Greek": {
    "σφυρηλατώ": "forge", "δημιουργώ": "forge", "είναι": "be",
    "καλώ": "conjure", "συνάρτηση": "conjure", "επιστρέφω": "yield",
    "σκέφτομαι": "ponder", "αν": "ponder", "αλλιώς": "otherwise",
    "βρόχος": "cycle", "όσο": "cycle", "επαναλαμβάνω": "iterate",
    "για": "iterate", "μέσω": "through", "μέσα": "within",
    "σε": "within", "πετάω": "yeet", "παρακάμπτω": "skip",
    "μιλάω": "speak", "εμφάνισε": "speak", "τύπωσε": "speak",
    "ουσία": "essence", "κλάση": "essence", "επεκτείνω": "extend",
    "εαυτός": "self", "γονέας": "super", "νέο": "new",
    "δοκιμή": "attempt", "σώζω": "rescue", "πιάνω": "rescue",
    "επίσης": "also", "και": "also", "ή": "either",
    "δεν": "isnt", "ίσο": "equals", "διαφέρει": "differs",
    "ναι": "yep", "αληθές": "yep", "όχι": "nope",
    "ψευδές": "nope", "κενό": "void", "εισαγωγή": "summon",
    "ασύγχρονο": "async", "περιμένω": "await", "παράγω": "spawn",
  },
  "Hebrew": {
    "לחשל": "forge", "ליצור": "forge", "להיות": "be", "הוא": "be",
    "לזמן": "conjure", "פונקציה": "conjure", "להחזיר": "yield",
    "לחשוב": "ponder", "אם": "ponder", "אחרת": "otherwise",
    "לולאה": "cycle", "כלעוד": "cycle", "לחזור": "iterate",
    "לכל": "iterate", "דרך": "through", "בתוך": "within",
    "לזרוק": "yeet", "לדלג": "skip", "לדבר": "speak",
    "להציג": "speak", "להדפיס": "speak", "מהות": "essence",
    "מחלקה": "essence", "להרחיב": "extend", "עצמי": "self",
    "הורה": "super", "חדש": "new", "לנסות": "attempt",
    "להציל": "rescue", "לתפוס": "rescue", "גם": "also",
    "ו": "also", "או": "either", "לא": "isnt",
    "שווה": "equals", "שונה": "differs", "כן": "yep",
    "אמת": "yep", "שקר": "nope",
    "ריק": "void", "לייבא": "summon", "אסינכרוני": "async",
    "לחכות": "await", "להוליד": "spawn",
  },
  "Ukrainian": {
    "кувати": "forge", "створити": "forge", "бути": "be", "є": "be",
    "викликати": "conjure", "функція": "conjure", "повернути": "yield",
    "обміркувати": "ponder", "якщо": "ponder", "інакше": "otherwise",
    "цикл": "cycle", "поки": "cycle", "перебрати": "iterate",
    "для": "iterate", "через": "through", "всередині": "within",
    "в": "within", "кинути": "yeet", "пропустити": "skip",
    "сказати": "speak", "показати": "speak", "вивести": "speak",
    "сутність": "essence", "клас": "essence", "розширити": "extend",
    "себе": "self", "батько": "super", "новий": "new",
    "спроба": "attempt", "спробувати": "attempt", "врятувати": "rescue",
    "зловити": "rescue", "також": "also", "і": "also",
    "або": "either", "не": "isnt", "дорівнює": "equals",
    "відрізняється": "differs", "так": "yep", "істина": "yep",
    "ні": "nope", "хиба": "nope", "порожньо": "void",
    "призвати": "summon", "імпорт": "summon", "асинхронний": "async",
    "чекати": "await", "породити": "spawn",
  },
  "Czech": {
    "kovat": "forge", "vytvořit": "forge", "být": "be", "je": "be",
    "vyvolat": "conjure", "funkce": "conjure", "vrátit": "yield",
    "uvážit": "ponder", "pokud": "ponder", "jinak": "otherwise",
    "smyčka": "cycle", "dokud": "cycle", "iterovat": "iterate",
    "pro": "iterate", "skrz": "through", "uvnitř": "within",
    "v": "within", "hodit": "yeet", "přeskočit": "skip",
    "říci": "speak", "zobrazit": "speak", "vytisknout": "speak",
    "podstata": "essence", "třída": "essence", "rozšířit": "extend",
    "sám": "self", "rodič": "super", "nový": "new",
    "zkusit": "attempt", "zachránit": "rescue", "chytit": "rescue",
    "také": "also", "a": "also", "nebo": "either",
    "není": "isnt", "rovná": "equals", "liší": "differs",
    "ano": "yep", "pravda": "yep", "ne": "nope",
    "nepravda": "nope", "prázdný": "void", "importovat": "summon",
    "asynchronní": "async", "čekat": "await", "vytvořit_proces": "spawn",
  },
  "Romanian": {
    "forja": "forge", "crea": "forge", "fi": "be", "este": "be",
    "evoca": "conjure", "funcție": "conjure", "funcția": "conjure",
    "întoarce": "yield", "returna": "yield", "gândi": "ponder",
    "dacă": "ponder", "altfel": "otherwise", "buclă": "cycle",
    "câttimp": "cycle", "itera": "iterate", "pentru": "iterate",
    "prin": "through", "în_interior": "within", "în": "within",
    "arunca": "yeet", "sări": "skip", "spune": "speak",
    "arată": "speak", "afișează": "speak", "esență": "essence",
    "clasă": "essence", "extinde": "extend", "sine": "self",
    "părinte": "super", "nou": "new", "încearcă": "attempt",
    "salvează": "rescue", "prinde": "rescue", "de_asemenea": "also",
    "și": "also", "sau": "either", "nu_este": "isnt",
    "egal": "equals", "diferă": "differs", "da": "yep",
    "adevărat": "yep", "nu": "nope", "fals": "nope",
    "gol": "void", "importa": "summon", "asincron": "async",
    "așteaptă": "await", "genera": "spawn",
  },
  "Hungarian": {
    "kovácsol": "forge", "létrehoz": "forge", "lenni": "be", "legyen": "be",
    "idéz": "conjure", "függvény": "conjure", "visszaad": "yield",
    "fontol": "ponder", "ha": "ponder", "különben": "otherwise",
    "ciklus": "cycle", "amíg": "cycle", "iterál": "iterate",
    "minden": "iterate", "keresztül": "through", "belül": "within",
    "ban": "within", "dob": "yeet", "átugor": "skip",
    "mond": "speak", "mutat": "speak", "kiír": "speak",
    "lényeg": "essence", "osztály": "essence", "bővít": "extend",
    "maga": "self", "szülő": "super", "új": "new",
    "próba": "attempt", "megpróbál": "attempt", "ment": "rescue",
    "elkap": "rescue", "is": "also", "és": "also",
    "vagy": "either", "nem": "isnt", "egyenlő": "equals",
    "különbözik": "differs", "igen": "yep", "igaz": "yep",
    "hamis": "nope", "üres": "void",
    "behív": "summon", "importál": "summon", "aszinkron": "async",
    "vár": "await", "indít": "spawn",
  },
  "Bulgarian": {
    # forge — create / declare a variable. Accept many natural verbs.
    "изкова": "forge", "изковай": "forge", "създай": "forge", "създам": "forge",
    "създавам": "forge", "създаване": "forge", "направи": "forge", "направя": "forge",
    "правя": "forge", "нека": "forge", "дефинирай": "forge", "дефиниция": "forge",
    "обяви": "forge", "обявявам": "forge", "приеми": "forge", "вземи": "forge",
    "имаме": "forge", "имам": "forge",
    # be — assignment / equality binding
    "бъде": "be", "да_бъде": "be", "бъда": "be", "е": "be", "да_е": "be",
    "са": "be", "става": "be", "да_стане": "be", "стане": "be",
    "равняване": "be", "присвой": "be", "присвоявам": "be",
    "със_стойност": "be",
    # conjure — function / method definition
    "извикай": "conjure", "извикване": "conjure", "функция": "conjure",
    "метод": "conjure", "процедура": "conjure",
    "конструирай": "conjure",
    # yield — return value
    "върни": "yield", "връщам": "yield", "връщай": "yield",
    "отговори": "yield", "дай": "yield",
    # ponder — if / conditional
    "обмисли": "ponder", "ако": "ponder", "когато": "ponder", "в_случай": "ponder",
    "при_условие": "ponder", "провери": "ponder",
    # otherwise — else
    "иначе": "otherwise", "в_противен_случай": "otherwise", "иначе_ако": "otherwise",
    "обратно": "otherwise", "ако_не": "otherwise",
    # cycle — while loop
    "цикъл": "cycle", "докато": "cycle", "повтаряй": "cycle", "повтори": "cycle",
    "продължавай": "cycle", "върти": "cycle", "върти_се": "cycle",
    # iterate — for loop
    "обходи": "iterate", "обхождай": "iterate", "за_всеки": "iterate", "за": "iterate",
    "всеки": "iterate", "итерирай": "iterate", "минавай_през": "iterate",
    # through — over a collection
    "през": "through", "по": "through", "над": "through",
    # within — in / inside
    "вътре": "within", "вътре_в": "within", "в": "within", "сред": "within",
    # yeet — throw / break
    "хвърли": "yeet", "хвърлям": "yeet", "счупи": "yeet", "прекъсни": "yeet",
    "спри": "yeet", "излез": "yeet", "край": "yeet",
    # skip — continue
    "прескочи": "skip", "пропусни": "skip", "продължи": "skip", "следващ": "skip",
    # speak — print / output
    "кажи": "speak", "казвай": "speak", "изкрещи": "speak", "покажи": "speak",
    "показвай": "speak", "изведи": "speak", "извеждай": "speak",
    "отпечатай": "speak", "печатай": "speak", "изпиши": "speak", "пиши": "speak",
    "напиши": "speak", "принтирай": "speak", "принт": "speak",
    "логни": "speak", "съобщи": "speak",
    # essence — class
    "същност": "essence", "клас": "essence",
    "структура": "essence",
    # extend — inherit
    "разшири": "extend", "разширяване": "extend", "наследи": "extend",
    "наследяване": "extend", "произлиза": "extend",
    # self / super
    "себе_си": "self", "себе": "self", "този": "self", "тази": "self",
    "родител": "super", "родителят": "super", "наследник": "super", "баща": "super",
    # new — instantiate
    "нов": "new", "ново": "new", "нова": "new", "създай_нов": "new", "инстанция": "new",
    # attempt / rescue
    "опитай": "attempt", "опитвай": "attempt", "пробвай": "attempt",
    "опит_за": "attempt",
    "спаси": "rescue", "хвани": "rescue", "прихвани": "rescue",
    "при_грешка": "rescue", "ако_грешка": "rescue", "улови": "rescue",
    # logical
    "също": "also", "и": "also", "както_и": "also",
    "или": "either", "било_то": "either",
    "не_е": "isnt", "не": "isnt",
    "равно": "equals", "равно_на": "equals", "еднакво": "equals", "същото": "equals",
    "различно": "differs", "различно_от": "differs", "не_равно": "differs",
    # booleans
    "да": "yep", "вярно": "yep", "истина": "yep", "истинно": "yep", "истинско": "yep",
    "невярно": "nope", "лъжа": "nope", "грешно": "nope", "неистина": "nope",
    # void / null
    "празно": "void", "нищо": "void", "нула": "void", "нулева": "void", "липсва": "void",
    # summon — import
    "призови": "summon", "импортирай": "summon", "внеси": "summon", "вкарай": "summon",
    "включи": "summon", "зареди": "summon", "използвай": "summon",
    # async / await / spawn
    "асинхронен": "async", "асинхронно": "async", "паралелно": "async",
    "изчакай": "await", "чакай": "await", "почакай": "await",
    "породи": "spawn", "стартирай": "spawn", "пусни": "spawn", "изпълни": "spawn",
  },
}

SUPPORTED_LANGUAGES = list(KEYWORD_TABLES.keys())

_COMPILED_REPLACERS = {}
_PHRASE_NORMS = {}

def _build_phrase_norms(lang):
    if lang in _PHRASE_NORMS:
        return _PHRASE_NORMS[lang]
    table = KEYWORD_TABLES.get(lang, {})
    out = []
    for k in table.keys():
        if '_' in k:
            spaced = re.sub(r'_', r'\\s+', re.escape(k))
            # NB: re.escape escapes underscores too on older Pythons; keep \s+ replacement after escape
            spaced = spaced.replace(r'\_', '_').replace('_', r'\s+')
            pat = re.compile(r'(^|[^\w])' + spaced + r'(?=$|[^\w])', re.UNICODE)
            out.append((pat, k))
    _PHRASE_NORMS[lang] = out
    return out

def _compile_replacer(lang):
    if lang in _COMPILED_REPLACERS:
        return _COMPILED_REPLACERS[lang]
    table = KEYWORD_TABLES.get(lang, {})
    if not table:
        fn = lambda s: s
        _COMPILED_REPLACERS[lang] = fn
        return fn
    entries = sorted(table.items(), key=lambda kv: -len(kv[0]))
    pattern = '|'.join(re.escape(k) for k, _ in entries)
    if not pattern:
        fn = lambda s: s
        _COMPILED_REPLACERS[lang] = fn
        return fn
    regex = re.compile(r'(^|[^\w])(' + pattern + r')(?=$|[^\w])', re.UNICODE)
    mapping = dict(entries)
    def fn(src, _regex=regex, _map=mapping):
        return _regex.sub(lambda m: m.group(1) + _map.get(m.group(2), m.group(2)), src)
    _COMPILED_REPLACERS[lang] = fn
    return fn

def _segment_source(source):
    segs = []
    i = 0
    buf = []
    def flush(code):
        if buf:
            segs.append((code, ''.join(buf)))
            buf.clear()
    n = len(source)
    while i < n:
        c = source[i]
        # Line comments  // ...  or  # ...
        if (c == '/' and i + 1 < n and source[i+1] == '/') or c == '#':
            flush(True)
            end = source.find('\n', i)
            stop = n if end == -1 else end
            segs.append((False, source[i:stop]))
            i = stop
            continue
        if c in ('"', "'", '`'):
            flush(True)
            quote = c
            j = i + 1
            while j < n:
                if source[j] == '\\':
                    j += 2
                    continue
                if source[j] == quote:
                    j += 1
                    break
                j += 1
            segs.append((False, source[i:j]))
            i = j
            continue
        buf.append(c)
        i += 1
    flush(True)
    return segs

def has_non_ascii(code):
    return any(ord(ch) > 127 for ch in code)

_ENGLISH_RE = re.compile(r'\b(forge|be|conjure|ponder|cycle|speak|yield|set|say|if|else|end|while|return|kind|page|endpage|style|styles|theme|window|canvas|board)\b')

def detect_language(source):
    code_only = ' '.join(text for is_code, text in _segment_source(source) if is_code)
    english_hits = len(_ENGLISH_RE.findall(code_only))
    best_lang = None
    best_score = 0
    for lang in SUPPORTED_LANGUAGES:
        table = KEYWORD_TABLES[lang]
        score = 0
        for word in table.keys():
            if len(word) == 1 and word.isascii():
                continue
            head = word.split('_')[0]
            if head not in code_only:
                continue
            pat = re.escape(word).replace(r'\_', r'[\s_]+')
            if re.search(r'(?<!\w)' + pat + r'(?!\w)', code_only):
                score += 2 if not word.isascii() else 1
        if score > best_score:
            best_score = score
            best_lang = lang
    if best_score >= 2 and best_score > english_hits:
        return best_lang
    return None

def translate_source(source, source_language='auto'):
    """Returns (translated_source, detected_language_or_None)."""
    if not source:
        return source, None
    lang = source_language
    if lang == 'English':
        return source, 'English'
    if not lang or lang == 'auto':
        if not has_non_ascii(source):
            lang = detect_language(source)
            if not lang:
                return source, None
        else:
            lang = detect_language(source)
            if not lang:
                return source, None
    if lang not in KEYWORD_TABLES:
        return source, None
    replace = _compile_replacer(lang)
    phrase_norms = _build_phrase_norms(lang)
    out_parts = []
    for code, text in _segment_source(source):
        if not code:
            out_parts.append(text)
            continue
        t = text
        for pat, repl in phrase_norms:
            t = pat.sub(lambda m, r=repl: m.group(1) + r, t)
        t = replace(t)
        # Context fix: "forge name(" -> "conjure name(" (function decl).
        t = re.sub(r'\bforge(\s+(?:[^\W\d]\w*\s*\.\s*)*[^\W\d]\w*\s*\()', r'conjure\1', t, flags=re.UNICODE)
        out_parts.append(t)
    return ''.join(out_parts), lang


# ============= Lexer =============

# ============================================================
# Classic sdev shapes: sized memory layouts, desugared to peek/poke.
# Line-for-line port of src/lang/core/shapes.ts — keep the two in step
# (scripts/test-lowlevel-parity.ts). Runs in the Lexer, before anything
# else reads the source.
#   shape Uart ::            forge uart be Uart at 0x0900_0000
#     dr u32 at 0x00         speak(uart.fr)   → speak(peek32(uart + 24))
#     fr u32 at 0x18         uart.dr be 65    → poke32(uart + 0, 65)
#     buf [16] u8            size_of(Uart)    → 44
#   ;;
# ============================================================
_SHAPE_SCALARS = {
    'u8': (1, 'u'), 'u16': (2, 'u'), 'u32': (4, 'u'), 'u64': (8, 'u'),
    'i8': (1, 'i'), 'i16': (2, 'i'), 'i32': (4, 'i'), 'i64': (8, 'i'),
}

def _sh_is_digit(c):
    return '0' <= c <= '9'

def _sh_is_id_start(c):
    return c == '_' or 'A' <= c <= 'Z' or 'a' <= c <= 'z' or ord(c) >= 128

def _sh_is_id_char(c):
    return _sh_is_id_start(c) or _sh_is_digit(c)

def _sh_comment_at(line):
    cuts = [x for x in (line.find('//'), line.find('#')) if x >= 0]
    return min(cuts) if cuts else len(line)

def _sh_words(line):
    return [w for w in re.split(r'[ \t\r]+', line[:_sh_comment_at(line)].strip()) if w]

def _sh_is_head(w):
    return len(w) == 3 and w[0] == 'shape' and _sh_is_id_start(w[1][0]) and w[2] == '::'

def has_classic_shapes(src):
    if 'shape' not in src:
        return False
    return any(_sh_is_head(_sh_words(line)) for line in src.split('\n'))

def _sh_lex(text):
    toks = []
    i = 0
    n = len(text)
    cut = n
    while i < n:
        c = text[i]
        if c in ' \t\r':
            i += 1
            continue
        if c == '#' or (c == '/' and text[i + 1:i + 2] == '/'):
            cut = i
            break
        if c in '"\'':
            j = i + 1
            while j < n and text[j] != c:
                j += 2 if text[j] == '\\' else 1
            j = min(j + 1, n)
            toks.append(('str', text[i:j], i, j))
            i = j
            continue
        if _sh_is_digit(c):
            j = i
            while j < n and (_sh_is_id_char(text[j]) or text[j] == '.'):
                j += 1
            toks.append(('num', text[i:j], i, j))
            i = j
            continue
        if _sh_is_id_start(c):
            j = i
            while j < n and _sh_is_id_char(text[j]):
                j += 1
            toks.append(('id', text[i:j], i, j))
            i = j
            continue
        toks.append(('p', c, i, i + 1))
        i += 1
    return toks, cut

def _sh_parse_num(s):
    base = 10
    i = 0
    if len(s) > 2 and s[0] == '0' and s[1] in 'xXbBoO':
        base = {'x': 16, 'b': 2, 'o': 8}[s[1].lower()]
        i = 2
    v = 0
    any_ = False
    while i < len(s):
        if s[i] != '_':
            try:
                d = int(s[i], 16)
            except ValueError:
                return -1
            if d >= base:
                return -1
            v = v * base + d
            any_ = True
        i += 1
    return v if any_ else -1

def _sh_align_up(v, a):
    return -(-v // a) * a

def _sh_pair_at(toks, k, ch):
    return (0 <= k and k + 1 < len(toks) and toks[k][1] == ch and toks[k + 1][1] == ch
            and toks[k][3] == toks[k + 1][2])

def _sh_tok(toks, k):
    return toks[k] if 0 <= k < len(toks) else ('', None, 0, 0)

def desugar_classic_shapes(src):
    if not has_classic_shapes(src):
        return src
    lines = src.split('\n')
    shapes = {}
    def err(msg, li):
        return SdevError(msg, li + 1)

    # ---- 1. shape blocks → layouts, and blank lines
    li = 0
    while li < len(lines):
        w = _sh_words(lines[li])
        if not _sh_is_head(w):
            li += 1
            continue
        name = w[1]
        if name in shapes or name in _SHAPE_SCALARS:
            raise err(f'shape {name} is declared twice', li)
        sh = {'name': name, 'size': 0, 'align': 1, 'fields': {}}
        cursor = 0
        lines[li] = ''
        lj = li + 1
        while True:
            if lj >= len(lines):
                raise err(f'shape {name} has no `;;`', li)
            fw = _sh_words(lines[lj])
            lines[lj] = ''
            if len(fw) == 1 and fw[0] == ';;':
                break
            if fw:
                k = 0
                fname = fw[k]
                k += 1
                if not _sh_is_id_start(fname[0]):
                    raise err(f'shape {name}: "{fname}" is not a field name', lj)
                if fname in sh['fields']:
                    raise err(f'shape {name} has two fields called {fname}', lj)
                count = 0
                if k < len(fw) and fw[k][0] == '[':
                    m = re.match(r'^\[(.+)\]$', fw[k])
                    count = _sh_parse_num(m.group(1)) if m else -1
                    if count <= 0:
                        raise err(f'shape {name}: {fname} needs a whole number of elements, like [16] u8', lj)
                    k += 1
                typ = fw[k] if k < len(fw) else None
                k += 1
                sub = None
                if typ and typ in _SHAPE_SCALARS:
                    esz, kind = _SHAPE_SCALARS[typ]
                    ealign = esz
                elif typ and typ in shapes:
                    sub = shapes[typ]
                    esz = sub['size']
                    ealign = sub['align']
                    kind = 's'
                else:
                    raise err(f"shape {name}: {fname} needs a type (u8 u16 u32 u64 i8 i16 i32 i64 or an earlier shape), got {typ if typ is not None else 'nothing'}", lj)
                if k < len(fw) and fw[k] == 'at':
                    off = _sh_parse_num(fw[k + 1]) if k + 1 < len(fw) else -1
                    if off < 0:
                        raise err(f'shape {name}: {fname} at needs a whole-number offset', lj)
                    k += 2
                else:
                    off = _sh_align_up(cursor, ealign)
                if k != len(fw):
                    raise err(f'shape {name}: cannot read the field line "{" ".join(fw)}"', lj)
                cursor = max(cursor, off + esz * (count or 1))
                sh['align'] = max(sh['align'], ealign)
                sh['fields'][fname] = {'off': off, 'esz': esz, 'kind': kind, 'sub': sub, 'count': count}
            lj += 1
        sh['size'] = _sh_align_up(cursor, sh['align'])
        shapes[name] = sh
        li = lj + 1

    # ---- 2. scopes: which names are views of which shape
    scope_of = [0] * len(lines)
    views = [{}]
    params = [set()]
    depth = 0
    scope = 0
    for li in range(len(lines)):
        toks, _ = _sh_lex(lines[li])
        if toks and toks[0][1] == 'conjure' and toks[0][0] == 'id' and depth == 0:
            scope = len(views)
            views.append({})
            params.append(set())
            k = 1
            while k < len(toks) and toks[k][1] != '(':
                k += 1
            k += 1
            while k < len(toks) and toks[k][1] != ')':
                if toks[k][0] == 'id':
                    params[scope].add(toks[k][1])
                k += 1
        scope_of[li] = scope
        for k in range(len(toks)):
            start = k == 0 or _sh_pair_at(toks, k - 2, ':') or _sh_pair_at(toks, k - 2, ';')
            if not start:
                continue
            p = k
            if toks[p][1] == 'forge' and toks[p][0] == 'id':
                p += 1
            if not (_sh_tok(toks, p)[0] == 'id' and _sh_tok(toks, p + 1)[1] == 'be'):
                continue
            x = toks[p][1]
            is_view = _sh_tok(toks, p + 2)[0] == 'id' and _sh_tok(toks, p + 2)[1] in shapes and _sh_tok(toks, p + 3)[1] == 'at'
            v = toks[p + 2][1] if is_view else None
            m = views[scope]
            if x in m and m[x] != v:
                was = f'a {m[x]} view' if m[x] else 'a plain value'
                now = f'a {v} view' if v else 'a plain value'
                raise err(f'{x} is set both as {was} and as {now}; use another name', li)
            m[x] = v
        k = 0
        while k < len(toks):
            if _sh_pair_at(toks, k, ':'):
                depth += 1
                k += 1
            elif _sh_pair_at(toks, k, ';'):
                depth -= 1
                k += 1
            k += 1
        if depth <= 0:
            depth = 0
            scope = 0

    def view_of(scope, x):
        if scope > 0:
            if x in views[scope]:
                return views[scope][x]
            if x in params[scope]:
                return None
        return views[0].get(x)

    # ---- 3. rewrite field access
    ARRAY = {'array': True}
    def chain(text, toks, p, sh, scope, li):
        addr = toks[p][1]
        q = p + 1
        f = None
        while _sh_tok(toks, q)[1] == '.' and _sh_tok(toks, q + 1)[0] == 'id':
            if not sh:
                break
            fname = toks[q + 1][1]
            field = sh['fields'].get(fname)
            if not field:
                raise err(f"shape {sh['name']} has no field {fname}", li)
            f = field
            if field['off']:
                addr += f" + {field['off']}"
            q += 2
            sh = None
            if field['count']:
                if _sh_tok(toks, q)[1] != '[':
                    f = ARRAY
                    break
                d = 0
                r = q
                while r < len(toks):
                    if toks[r][1] == '[':
                        d += 1
                    if toks[r][1] == ']':
                        d -= 1
                        if d == 0:
                            break
                    r += 1
                if r >= len(toks):
                    raise err('missing ] after an index', li)
                inner = rewrite_text(text[toks[q][3]:toks[r][2]], scope, li)
                addr += f" + ({inner.strip()})" + (f" * {field['esz']}" if field['esz'] > 1 else '')
                q = r + 1
            if field['kind'] == 's':
                sh = field['sub']
                f = None
            else:
                break
        return q, addr, f

    def load_of(f, addr):
        peek = f"peek{f['esz'] * 8}({addr})"
        return f"__shape_i{f['esz'] * 8}({peek})" if f['kind'] == 'i' else peek

    def is_scalar(f):
        return f is not None and f is not ARRAY

    def rewrite_text(text, scope, li):
        toks, cut = _sh_lex(text)
        out = ''
        last = 0
        p = 0
        while p < len(toks):
            t = toks[p]
            if t[0] == 'id' and t[1] in shapes and _sh_tok(toks, p + 1)[1] == 'at':
                out += text[last:t[2]]
                last = toks[p + 1][3]
                p += 2
                continue
            if (t[1] == 'size_of' and _sh_tok(toks, p + 1)[1] == '(' and _sh_tok(toks, p + 2)[1] in shapes
                    and _sh_tok(toks, p + 3)[1] == ')'):
                out += text[last:t[2]] + str(shapes[toks[p + 2][1]]['size'])
                last = toks[p + 3][3]
                p += 4
                continue
            if (t[0] == 'id' and _sh_tok(toks, p + 1)[1] == '.' and _sh_tok(toks, p + 2)[0] == 'id'
                    and (p == 0 or toks[p - 1][1] != '.')):
                v = view_of(scope, t[1])
                if v:
                    q, addr, f = chain(text, toks, p, shapes[v], scope, li)
                    out += text[last:t[2]] + (load_of(f, addr) if is_scalar(f) else f'({addr})')
                    last = toks[q - 1][3]
                    p = q
                    continue
            p += 1
        return out + text[last:cut] + text[cut:]

    for li in range(len(lines)):
        text = lines[li]
        if not text:
            continue
        scope = scope_of[li]
        toks, cut = _sh_lex(text)
        out = ''
        last = 0
        k = 0
        while k < len(toks):
            start = k == 0 or _sh_pair_at(toks, k - 2, ':') or _sh_pair_at(toks, k - 2, ';')
            if not (start and toks[k][0] == 'id' and _sh_tok(toks, k + 1)[1] == '.' and _sh_tok(toks, k + 2)[0] == 'id'):
                k += 1
                continue
            v = view_of(scope, toks[k][1])
            if not v:
                k += 1
                continue
            q, addr, f = chain(text, toks, k, shapes[v], scope, li)
            if _sh_tok(toks, q)[1] != 'be':
                k += 1
                continue
            if not is_scalar(f):
                raise err(f'{toks[k][1]}.… be: only a number field (u8 … i64) can be set', li)
            e = q + 1
            d = 0
            while e < len(toks):
                s = toks[e][1]
                if s in '([':
                    d += 1
                if s in ')]':
                    d -= 1
                if d == 0 and _sh_pair_at(toks, e, ';'):
                    break
                e += 1
            value_end = toks[e][2] if e < len(toks) else cut
            value = rewrite_text(text[toks[q][3]:value_end], scope, li).strip()
            out += rewrite_text(text[last:toks[k][2]], scope, li) + f"poke{f['esz'] * 8}({addr}, {value})"
            last = value_end
            if e < len(toks):
                out += ' '
            k = e
        lines[li] = out + rewrite_text(text[last:], scope, li)
    return '\n'.join(lines)

class Lexer:
    def __init__(self, source: str, source_language: str = 'auto', translate: bool = True):
        # Classic shapes become peek/poke before anything else reads the source.
        source = desugar_classic_shapes(source)
        if translate and source_language != 'English' and source_language is not None:
            translated, detected = translate_source(source, source_language)
            self.source = translated
            self.detected_language = detected
        else:
            self.source = source
            self.detected_language = None
        self.pos = 0
        self.line = 1
        self.column = 1
        self.tokens: List[Token] = []
    
    def tokenize(self) -> List[Token]:
        while not self.is_at_end():
            self.scan_token()
        self.tokens.append(Token(TokenType.EOF, '', self.line, self.column))
        return self.tokens
    
    def scan_token(self):
        self.skip_whitespace()
        if self.is_at_end():
            return
        
        start_column = self.column
        char = self.advance()
        
        # Single character tokens
        single_tokens = {
            '(': TokenType.LPAREN,
            ')': TokenType.RPAREN,
            '[': TokenType.LBRACKET,
            ']': TokenType.RBRACKET,
            '{': TokenType.LBRACE,
            '}': TokenType.RBRACE,
            ',': TokenType.COMMA,
            '.': TokenType.DOT,
            '+': TokenType.PLUS,
            '*': TokenType.STAR,
            '%': TokenType.PERCENT,
            '^': TokenType.CARET,
            '~': TokenType.TILDE,
            '@': TokenType.AT,
        }
        
        if char in single_tokens:
            self.add_token(single_tokens[char], char, start_column)
            return
        
        # Two character tokens
        if char == '-':
            if self.peek() == '>':
                self.advance()
                self.add_token(TokenType.ARROW, '->', start_column)
            else:
                self.add_token(TokenType.MINUS, char, start_column)
            return
        
        if char == '|':
            if self.peek() == '>':
                self.advance()
                self.add_token(TokenType.PIPE, '|>', start_column)
            else:
                raise SdevError(f"Unexpected character: '{char}'", self.line, start_column)
            return
        
        if char == ':':
            if self.peek() == ':':
                self.advance()
                self.add_token(TokenType.DOUBLE_COLON, '::', start_column)
            else:
                self.add_token(TokenType.COLON, ':', start_column)
            return
        
        if char == ';':
            if self.peek() == ';':
                self.advance()
                self.add_token(TokenType.DOUBLE_SEMI, ';;', start_column)
            return
        
        if char == '/':
            if self.peek() == '/':
                # Comment - skip to end of line
                while not self.is_at_end() and self.peek() != '\n':
                    self.advance()
                return
            self.add_token(TokenType.SLASH, char, start_column)
            return
        
        if char == '#':
            # Also a comment
            while not self.is_at_end() and self.peek() != '\n':
                self.advance()
            return
        
        # `==` / `=>` / `!=`
        if char == '=' and self.peek() == '=':
            self.advance()
            self.add_token(TokenType.EQUALS, '==', start_column)
            return
        if char == '=' and self.peek() == '>':
            self.advance()
            self.add_token(TokenType.FATARROW, '=>', start_column)
            return
        if char == '!' and self.peek() == '=':
            self.advance()
            self.add_token(TokenType.DIFFERS, '!=', start_column)
            return

        if char == '<':
            if self.peek() == '>':
                self.advance()
                self.add_token(TokenType.DIFFERS, '<>', start_column)
            elif self.peek() == '=':
                self.advance()
                self.add_token(TokenType.ATMOST, '<=', start_column)
            elif self.peek() == '<':
                self.advance()
                self.add_token(TokenType.SHL, '<<', start_column)
            else:
                self.add_token(TokenType.LESS, '<', start_column)
            return
        
        if char == '>':
            if self.peek() == '=':
                self.advance()
                self.add_token(TokenType.ATLEAST, '>=', start_column)
            elif self.peek() == '>':
                self.advance()
                self.add_token(TokenType.SHR, '>>', start_column)
            else:
                self.add_token(TokenType.MORE, '>', start_column)
            return
        
        # String literals
        if char in '"\'`':
            self.scan_string(char, start_column)
            return
        
        # Numbers
        if char.isdigit():
            self.scan_number(char, start_column)
            return
        
        # Identifiers and keywords
        if char.isalpha() or char == '_':
            self.scan_identifier(char, start_column)
            return
        
        raise SdevError(f"Unexpected character: '{char}'", self.line, start_column)
    
    def scan_string(self, quote: str, start_column: int):
        value = ''
        start_line = self.line
        while not self.is_at_end() and self.peek() != quote:
            if self.peek() == '\n':
                if quote == '`':
                    value += self.advance()
                    self.line += 1
                    self.column = 1
                    continue
                raise SdevError('Unterminated string', start_line, start_column)
            if self.peek() == '\\':
                self.advance()
                if self.is_at_end():
                    raise SdevError('Unterminated string', start_line, start_column)
                escaped = self.advance()
                escapes = {'n': '\n', 't': '\t', 'r': '\r', '\\': '\\', '"': '"', "'": "'", '`': '`', '0': '\0'}
                value += escapes.get(escaped, escaped)
            else:
                value += self.advance()
        if self.is_at_end():
            raise SdevError('Unterminated string', start_line, start_column)
        self.advance()  # closing quote
        self.add_token(TokenType.STRING, value, start_column)
    
    def scan_number(self, first: str, start_column: int):
        # Radix literals: 0x / 0b / 0o, underscores allowed as separators
        # (matches the TypeScript lexer and the v2 lexers).
        if first == '0' and self.peek() in 'xXbBoO':
            base = {'x': 16, 'b': 2, 'o': 8}[self.peek().lower()]
            digits = '0123456789abcdef'[:base]
            if self.peek_next().lower() in digits:
                self.advance()
                text = ''
                while self.peek().lower() in digits or self.peek() == '_':
                    ch = self.advance()
                    if ch != '_':
                        text += ch
                self.add_token(TokenType.NUMBER, str(int(text, base)), start_column)
                return
        value = first
        while self.peek().isdigit():
            value += self.advance()
        if self.peek() == '.' and self.peek_next().isdigit():
            value += self.advance()
            while self.peek().isdigit():
                value += self.advance()
        # Scientific notation
        if self.peek().lower() == 'e':
            value += self.advance()
            if self.peek() in '+-':
                value += self.advance()
            while self.peek().isdigit():
                value += self.advance()
        self.add_token(TokenType.NUMBER, value, start_column)
    
    def scan_identifier(self, first: str, start_column: int):
        value = first
        while self.peek().isalnum() or self.peek() == '_':
            value += self.advance()
        token_type = KEYWORDS.get(value, TokenType.IDENTIFIER)
        self.add_token(token_type, value, start_column)
    
    def skip_whitespace(self):
        while not self.is_at_end():
            char = self.peek()
            if char in ' \t\r':
                self.advance()
            elif char == '\n':
                self.line += 1
                self.column = 0
                self.advance()
            else:
                break
    
    def is_at_end(self) -> bool:
        return self.pos >= len(self.source)
    
    def peek(self) -> str:
        return self.source[self.pos] if self.pos < len(self.source) else '\0'
    
    def peek_next(self) -> str:
        return self.source[self.pos + 1] if self.pos + 1 < len(self.source) else '\0'
    
    def advance(self) -> str:
        char = self.source[self.pos]
        self.pos += 1
        self.column += 1
        return char
    
    def add_token(self, token_type: TokenType, value: str, column: int):
        self.tokens.append(Token(token_type, value, self.line, column))

# ============= AST Nodes =============

@dataclass
class ASTNode:
    line: int

@dataclass
class NumberLiteral(ASTNode):
    value: float

@dataclass
class StringLiteral(ASTNode):
    value: str

@dataclass
class BooleanLiteral(ASTNode):
    value: bool

@dataclass
class NullLiteral(ASTNode):
    pass

@dataclass
class Identifier(ASTNode):
    name: str

@dataclass
class BinaryExpr(ASTNode):
    operator: str
    left: ASTNode
    right: ASTNode

@dataclass
class UnaryExpr(ASTNode):
    operator: str
    operand: ASTNode

@dataclass
class CallExpr(ASTNode):
    callee: ASTNode
    args: List[ASTNode]

@dataclass
class IndexExpr(ASTNode):
    obj: ASTNode
    index: ASTNode

@dataclass
class SliceExpr(ASTNode):
    obj: ASTNode
    start: Optional[ASTNode]
    end: Optional[ASTNode]
    step: Optional[ASTNode]

@dataclass
class MemberExpr(ASTNode):
    obj: ASTNode
    property: str

@dataclass
class ArrayLiteral(ASTNode):
    elements: List[ASTNode]

@dataclass
class DictLiteral(ASTNode):
    entries: List[Tuple[ASTNode, ASTNode]]

@dataclass
class LambdaExpr(ASTNode):
    params: List[str]
    body: ASTNode

@dataclass
class LetStatement(ASTNode):
    name: str
    value: ASTNode
    is_fixed: bool = False

@dataclass
class AssignStatement(ASTNode):
    name: str
    value: ASTNode

@dataclass
class IndexAssignStatement(ASTNode):
    obj: ASTNode
    index: ASTNode
    value: ASTNode

@dataclass
class MemberAssignStatement(ASTNode):
    obj: ASTNode
    property: str
    value: ASTNode

@dataclass
class IfStatement(ASTNode):
    condition: ASTNode
    then_branch: 'BlockStatement'
    else_branch: Optional[Union['BlockStatement', 'IfStatement']] = None

@dataclass
class WhileStatement(ASTNode):
    condition: ASTNode
    body: 'BlockStatement'

@dataclass
class ForInStatement(ASTNode):
    var_name: str
    iterable: ASTNode
    body: 'BlockStatement'
    # `iterate a, b through pairs` binds several names; `otherwise ::` runs when the loop did not break
    var_names: Optional[List[str]] = None
    else_block: Optional['BlockStatement'] = None

@dataclass
class TryStatement(ASTNode):
    try_block: 'BlockStatement'
    error_var: Optional[str]
    catch_block: Optional['BlockStatement']
    finally_block: Optional['BlockStatement'] = None

@dataclass
class RaiseStatement(ASTNode):
    error: Optional[ASTNode]

@dataclass
class FuncDeclaration(ASTNode):
    name: str
    params: List[str]
    body: 'BlockStatement'
    pattern_params: Optional[List[Any]] = None
    guard: Optional[ASTNode] = None

@dataclass
class ReturnStatement(ASTNode):
    value: Optional[ASTNode] = None

@dataclass
class BreakStatement(ASTNode):
    pass

@dataclass
class ContinueStatement(ASTNode):
    pass

@dataclass
class BlockStatement(ASTNode):
    statements: List[ASTNode]

@dataclass
class ExpressionStatement(ASTNode):
    expression: ASTNode

# ============= OOP AST Nodes =============

@dataclass
class ClassDeclaration(ASTNode):
    name: str
    parent: Optional[str]
    methods: List['MethodDeclaration']
    static_methods: List['MethodDeclaration']
    constructor: Optional['MethodDeclaration']

@dataclass
class MethodDeclaration(ASTNode):
    name: str
    params: List[str]
    body: 'BlockStatement'
    is_private: bool = False

@dataclass
class NewExpr(ASTNode):
    class_name: str
    args: List[ASTNode]

@dataclass
class SelfExpr(ASTNode):
    pass

@dataclass
class SuperExpr(ASTNode):
    method: Optional[str] = None
    args: Optional[List[ASTNode]] = None

@dataclass
class PropertyAccessExpr(ASTNode):
    obj: ASTNode
    property: str

# ============= Async AST Nodes =============

@dataclass
class AsyncFuncDeclaration(ASTNode):
    name: str
    params: List[str]
    body: 'BlockStatement'

@dataclass
class AwaitExpr(ASTNode):
    expression: ASTNode

@dataclass
class SpawnExpr(ASTNode):
    expressions: List[ASTNode]

@dataclass
class RefineDeclaration(ASTNode):
    target_name: str
    is_function_refine: bool
    params: List[str]
    methods: List['MethodDeclaration']
    fields: List['LetStatement']
    body: Optional['BlockStatement'] = None

@dataclass
class FeatureDeclaration(ASTNode):
    name: str
    requires: List[str]
    excludes: List[str]
    refinements: List[RefineDeclaration]
    methods: List[FuncDeclaration]
    fields: List['LetStatement']
    statements: List[ASTNode]

@dataclass
class WithStatement(ASTNode):
    items: List[Tuple[ASTNode, Optional[str]]]
    body: 'BlockStatement'

@dataclass
class Program(ASTNode):
    statements: List[ASTNode]

# ============= Parser =============

class Parser:
    def __init__(self, tokens: List[Token]):
        self.tokens = tokens
        self.pos = 0
    
    def parse(self) -> Program:
        statements = []
        while not self.is_at_end():
            stmt = self.parse_statement()
            if stmt:
                statements.append(stmt)
        return Program(1, statements)
    
    def parse_statement(self) -> Optional[ASTNode]:
        if self.check(TokenType.FORGE):
            if self.pos + 2 < len(self.tokens) and \
               self.tokens[self.pos + 1].type == TokenType.IDENTIFIER and \
               self.tokens[self.pos + 2].type == TokenType.LPAREN:
                return self.parse_conjure_declaration()
            return self.parse_forge_statement()
        if self.check(TokenType.CONJURE):
            return self.parse_conjure_declaration()
        if self._is_fixed_start():
            fixed_tok = self.advance()
            name = self.consume(TokenType.IDENTIFIER, "Expected variable name").value
            self.consume(TokenType.BE, "Expected 'be'")
            return LetStatement(fixed_tok.line, name, self.parse_expression(), True)
        if self._is_hurl_start():
            hurl_tok = self.advance()
            nxt = self.peek()
            if nxt.type == TokenType.EOF or nxt.line != hurl_tok.line or nxt.type == TokenType.DOUBLE_SEMI:
                return RaiseStatement(hurl_tok.line, None)
            return RaiseStatement(hurl_tok.line, self.parse_expression())
        if self.check(TokenType.ASYNC):
            return self.parse_async_declaration()
        if self.check(TokenType.ESSENCE):
            return self.parse_class_declaration()
        if self.check(TokenType.PONDER):
            return self.parse_ponder_statement()
        if self.check(TokenType.CYCLE):
            return self.parse_cycle_statement()
        if self.check(TokenType.WITHIN):
            return self.parse_within_statement()
        if self.check(TokenType.ITERATE):
            return self.parse_iterate_statement()
        if self.check(TokenType.YIELD):
            return self.parse_yield_statement()
        if self.check(TokenType.YEET):
            return self.parse_break_statement()
        if self.check(TokenType.SKIP):
            return self.parse_continue_statement()
        if self.check(TokenType.ATTEMPT):
            return self.parse_attempt_statement()
        if self.check(TokenType.DOUBLE_COLON):
            return self.parse_block_statement()
        if self.check(TokenType.SUMMON):
            tok = self.advance()
            if self.check(TokenType.STRING):
                self.advance()
            return ExpressionStatement(tok.line, NullLiteral(tok.line))
        tok = self.peek()
        if self._is_contextual_feature_start():
            return self.parse_feature_declaration()
        if self._is_contextual_refine_start():
            return self.parse_refine_declaration()
        if tok.type == TokenType.IDENTIFIER and tok.value == 'with':
            return self.parse_with_statement()
        if tok.type == TokenType.IDENTIFIER and tok.value == 'use':
            self.advance()
            if self.check(TokenType.STRING):
                self.advance()
            return ExpressionStatement(tok.line, NullLiteral(tok.line))
        if tok.type == TokenType.IDENTIFIER and tok.value == 'set':
            depth = 0
            has_to = False
            for idx in range(self.pos + 1, len(self.tokens)):
                t = self.tokens[idx]
                if t.type in (TokenType.LPAREN, TokenType.LBRACKET, TokenType.LBRACE):
                    depth += 1
                elif t.type in (TokenType.RPAREN, TokenType.RBRACKET, TokenType.RBRACE):
                    depth -= 1
                elif depth == 0 and t.type == TokenType.IDENTIFIER and t.value == 'to':
                    has_to = True
                    break
                elif depth == 0 and (t.type in (TokenType.DOUBLE_COLON, TokenType.DOUBLE_SEMI, TokenType.EOF) or t.line != tok.line):
                    break
            if has_to:
                set_tok = self.advance()
                target = self.parse_expression()
                if not (self.check(TokenType.IDENTIFIER) and self.peek().value == 'to'):
                    raise SdevError("Expected 'to' in set statement", set_tok.line)
                self.advance()
                val = self.parse_expression()
                if isinstance(target, Identifier):
                    return LetStatement(set_tok.line, target.name, val)
                if isinstance(target, IndexExpr):
                    return IndexAssignStatement(set_tok.line, target.obj, target.index, val)
                if isinstance(target, MemberExpr):
                    return MemberAssignStatement(set_tok.line, target.obj, target.property, val)
                raise SdevError('Invalid assignment target', set_tok.line)
        return self.parse_expression_statement()
    
    def _is_fixed_start(self) -> bool:
        """`fixed` / `const` / `val` start a constant only as `fixed name be …` (contextual, like the TS parser)."""
        t = self.peek()
        if t.type != TokenType.IDENTIFIER or t.value not in ('fixed', 'const', 'val'):
            return False
        if self.pos + 2 >= len(self.tokens):
            return False
        return self.tokens[self.pos + 1].type == TokenType.IDENTIFIER and self.tokens[self.pos + 2].type == TokenType.BE

    def _is_hurl_start(self) -> bool:
        """`hurl value` at the start of a statement (`hurl` stays a name in `hurl be 3`, `hurl.x`, `hurl[0]`)."""
        t = self.peek()
        if t.type != TokenType.IDENTIFIER or t.value != 'hurl':
            return False
        nxt = self.tokens[self.pos + 1] if self.pos + 1 < len(self.tokens) else None
        return nxt is None or nxt.type not in (TokenType.BE, TokenType.DOT, TokenType.LBRACKET, TokenType.COMMA)

    def parse_forge_statement(self) -> LetStatement:
        forge_token = self.consume(TokenType.FORGE, "Expected 'forge'")
        name = self.consume(TokenType.IDENTIFIER, "Expected variable name").value
        self.consume(TokenType.BE, "Expected 'be'")
        value = self.parse_expression()
        return LetStatement(forge_token.line, name, value)
    
    def _parse_func_param_pattern(self):
        t = self.peek()
        if t.type == TokenType.IDENTIFIER and t.value == '_':
            self.advance()
            return ('wild',)
        if t.type in (TokenType.NUMBER, TokenType.STRING, TokenType.YEP, TokenType.NOPE, TokenType.VOID, TokenType.MINUS):
            val = self.parse_unary()
            return ('lit', val)
        if self.match(TokenType.LBRACKET):
            elems = []
            rest_name = None
            if not self.check(TokenType.RBRACKET):
                while True:
                    if self.check(TokenType.RBRACKET):
                        break
                    if self.match(TokenType.STAR):
                        rest_name = self.consume(TokenType.IDENTIFIER, "Expected rest name").value
                    else:
                        elems.append(self._parse_func_param_pattern())
                    if not self.match(TokenType.COMMA):
                        break
            self.consume(TokenType.RBRACKET, "Expected ']'")
            return ('seq', elems, rest_name)
        if self.match(TokenType.LBRACE):
            entries = []
            if not self.check(TokenType.RBRACE):
                while True:
                    if self.check(TokenType.RBRACE):
                        break
                    kt = self.peek()
                    if kt.type == TokenType.IDENTIFIER and self.pos + 1 < len(self.tokens) and self.tokens[self.pos + 1].type == TokenType.COLON:
                        self.advance()
                        k_expr = StringLiteral(kt.line, kt.value)
                    else:
                        k_expr = self.parse_expression()
                    self.consume(TokenType.COLON, "Expected ':' in mapping pattern")
                    entries.append((k_expr, self._parse_func_param_pattern()))
                    if not self.match(TokenType.COMMA):
                        break
            self.consume(TokenType.RBRACE, "Expected '}'")
            return ('map', entries)
        if t.type == TokenType.IDENTIFIER and self.pos + 1 < len(self.tokens) and self.tokens[self.pos + 1].type == TokenType.LPAREN:
            cname = self.advance().value
            self.advance() # '('
            sub = []
            if not self.check(TokenType.RPAREN):
                sub.append(self._parse_func_param_pattern())
                while self.match(TokenType.COMMA):
                    sub.append(self._parse_func_param_pattern())
            self.consume(TokenType.RPAREN, "Expected ')'")
            return ('adt', cname, sub)
        name = self.consume(TokenType.IDENTIFIER, "Expected parameter name").value
        return ('cap', name)

    def _is_pattern_param_start(self) -> bool:
        t = self.peek()
        if t.type in (TokenType.NUMBER, TokenType.STRING, TokenType.YEP, TokenType.NOPE, TokenType.VOID, TokenType.MINUS, TokenType.LBRACKET, TokenType.LBRACE):
            return True
        if t.type == TokenType.IDENTIFIER and t.value == '_':
            return True
        if t.type == TokenType.IDENTIFIER and self.pos + 1 < len(self.tokens) and self.tokens[self.pos + 1].type == TokenType.LPAREN:
            return True
        return False

    def parse_conjure_declaration(self) -> FuncDeclaration:
        if self.check(TokenType.FORGE):
            conjure_token = self.consume(TokenType.FORGE, "Expected 'forge'")
        else:
            conjure_token = self.consume(TokenType.CONJURE, "Expected 'conjure'")
        name = self.consume(TokenType.IDENTIFIER, "Expected function name").value
        self.consume(TokenType.LPAREN, "Expected '('")
        
        params = []
        pattern_params = []
        if not self.check(TokenType.RPAREN):
            while True:
                if self.check(TokenType.RPAREN):
                    break
                if self._is_pattern_param_start():
                    pat = self._parse_func_param_pattern()
                    params.append(f'__pat_{len(params)}')
                    pattern_params.append(pat)
                else:
                    if self.match(TokenType.SELF):
                        params.append('self')
                    else:
                        params.append(self.consume(TokenType.IDENTIFIER, "Expected parameter name").value)
                    pattern_params.append(None)
                if not self.match(TokenType.COMMA):
                    break
        self.consume(TokenType.RPAREN, "Expected ')'")

        guard = None
        if self.check(TokenType.IDENTIFIER) and self.peek().value == 'when':
            self.advance()
            guard = self.parse_expression()

        if self.match(TokenType.FATARROW):
            expr = self.parse_expression()
            body = BlockStatement(expr.line, [ReturnStatement(expr.line, expr)])
        else:
            body = self.parse_block_statement()
        has_pats = any(p is not None for p in pattern_params)
        return FuncDeclaration(conjure_token.line, name, params, body, pattern_params if has_pats else None, guard)
    
    def parse_ponder_statement(self) -> IfStatement:
        ponder_token = self.consume(TokenType.PONDER, "Expected 'ponder'")
        condition = self.parse_expression()
        then_branch = self.parse_block_statement()
        
        else_branch = None
        if self.match(TokenType.OTHERWISE):
            if self.check(TokenType.PONDER):
                else_branch = self.parse_ponder_statement()
            else:
                else_branch = self.parse_block_statement()
        
        return IfStatement(ponder_token.line, condition, then_branch, else_branch)
    
    def parse_cycle_statement(self) -> WhileStatement:
        cycle_token = self.consume(TokenType.CYCLE, "Expected 'cycle'")
        condition = self.parse_expression()
        body = self.parse_block_statement()
        return WhileStatement(cycle_token.line, condition, body)
    
    def parse_within_statement(self) -> ForInStatement:
        within_token = self.consume(TokenType.WITHIN, "Expected 'within'")
        var_name = self.consume(TokenType.IDENTIFIER, "Expected variable name").value
        self.consume(TokenType.BE, "Expected 'be'") 
        iterable = self.parse_expression()
        body = self.parse_block_statement()
        return ForInStatement(within_token.line, var_name, iterable, body)
    
    # iterate item[, item2] through list :: body ;; [otherwise :: ;;]  (mirrors parser.ts)
    def parse_iterate_statement(self) -> ForInStatement:
        iterate_token = self.consume(TokenType.ITERATE, "Expected 'iterate'")
        nxt = self.tokens[self.pos + 1] if self.pos + 1 < len(self.tokens) else None
        if self.peek().value == 'each' and nxt is not None and nxt.type not in (TokenType.THROUGH, TokenType.WITHIN):
            self.advance()
        names = [self.consume(TokenType.IDENTIFIER, "Expected variable name").value]
        while self.match(TokenType.COMMA):
            names.append(self.consume(TokenType.IDENTIFIER, "Expected variable name").value)
        if not self.match(TokenType.WITHIN):
            self.consume(TokenType.THROUGH, "Expected 'through'")
        iterable = self.parse_expression()
        body = self.parse_block_statement()
        else_block = None
        nxt = self.tokens[self.pos + 1] if self.pos + 1 < len(self.tokens) else None
        if self.check(TokenType.OTHERWISE) and nxt is not None and nxt.type == TokenType.DOUBLE_COLON:
            self.advance()
            else_block = self.parse_block_statement()
        return ForInStatement(iterate_token.line, names[0], iterable, body,
                              names if len(names) > 1 else None, else_block)

    def parse_yield_statement(self) -> ReturnStatement:
        yield_token = self.consume(TokenType.YIELD, "Expected 'yield'")
        value = None
        if not self.check(TokenType.DOUBLE_SEMI) and not self.is_at_end():
            if not self.check(TokenType.FORGE) and not self.check(TokenType.CONJURE) and \
               not self.check(TokenType.PONDER) and not self.check(TokenType.CYCLE):
                value = self.parse_expression()
        return ReturnStatement(yield_token.line, value)
    
    def parse_break_statement(self) -> BreakStatement:
        yeet_token = self.consume(TokenType.YEET, "Expected 'yeet'")
        return BreakStatement(yeet_token.line)
    
    def parse_continue_statement(self) -> ContinueStatement:
        skip_token = self.consume(TokenType.SKIP, "Expected 'skip'")
        return ContinueStatement(skip_token.line)
    
    def parse_attempt_statement(self) -> TryStatement:
        attempt_token = self.consume(TokenType.ATTEMPT, "Expected 'attempt'")
        try_block = self.parse_block_statement()
        
        error_var = None
        catch_block = None
        if self.match(TokenType.RESCUE):
            if self.check(TokenType.IDENTIFIER):
                error_var = self.consume(TokenType.IDENTIFIER, "Expected error variable").value
            catch_block = self.parse_block_statement()
        finally_block = None
        if self.check(TokenType.IDENTIFIER) and self.peek().value == 'ensure' and \
           self.pos + 1 < len(self.tokens) and self.tokens[self.pos + 1].type == TokenType.DOUBLE_COLON:
            self.advance()
            finally_block = self.parse_block_statement()
        
        return TryStatement(attempt_token.line, try_block, error_var, catch_block, finally_block)
    
    def parse_block_statement(self) -> BlockStatement:
        colon_token = self.consume(TokenType.DOUBLE_COLON, "Expected '::'")
        statements = []
        while not self.check(TokenType.DOUBLE_SEMI) and not self.is_at_end():
            stmt = self.parse_statement()
            if stmt:
                statements.append(stmt)
        self.consume(TokenType.DOUBLE_SEMI, "Expected ';;'")
        return BlockStatement(colon_token.line, statements)
    
    def parse_expression_statement(self) -> Optional[ASTNode]:
        head = self.peek()
        if head.type == TokenType.IDENTIFIER and head.value in ('say', 'speak', 'print'):
            nxt = self.tokens[self.pos + 1] if self.pos + 1 < len(self.tokens) else None
            if nxt and nxt.line == head.line and nxt.type in (TokenType.STRING, TokenType.NUMBER, TokenType.IDENTIFIER, TokenType.LBRACKET, TokenType.MINUS, TokenType.YEP, TokenType.NOPE, TokenType.VOID, TokenType.SELF, TokenType.ISNT):
                if not (nxt.type == TokenType.IDENTIFIER and nxt.value in ('to', 'be')):
                    self.advance()
                    arg = self.parse_expression()
                    return ExpressionStatement(head.line, CallExpr(head.line, Identifier(head.line, head.value), [arg]))
        expr = self.parse_expression()
        
        if self.match(TokenType.BE):
            value = self.parse_expression()
            
            if isinstance(expr, Identifier):
                return AssignStatement(expr.line, expr.name, value)
            if isinstance(expr, IndexExpr):
                return IndexAssignStatement(expr.line, expr.obj, expr.index, value)
            if isinstance(expr, MemberExpr):
                return MemberAssignStatement(expr.line, expr.obj, expr.property, value)
            raise SdevError('Invalid assignment target', expr.line)
        
        return ExpressionStatement(expr.line, expr)
    
    def parse_expression(self) -> ASTNode:
        return self.parse_ternary()
    
    def parse_ternary(self) -> ASTNode:
        expr = self.parse_pipe()
        
        if self.match(TokenType.TILDE):
            then_val = self.parse_expression()
            self.consume(TokenType.COLON, "Expected ':' in ternary")
            else_val = self.parse_expression()
            # Create inline if expression
            return CallExpr(expr.line, Identifier(expr.line, '__ternary__'), [expr, then_val, else_val])
        
        return expr
    
    def parse_pipe(self) -> ASTNode:
        left = self.parse_or()
        
        while self.match(TokenType.PIPE):
            right = self.parse_or()
            if isinstance(right, CallExpr):
                right.args.insert(0, left)
                left = right
            elif isinstance(right, Identifier):
                left = CallExpr(left.line, right, [left])
            else:
                raise SdevError('Pipe target must be a function or call', right.line)
        
        return left
    
    def parse_or(self) -> ASTNode:
        left = self.parse_and()
        while self.match(TokenType.EITHER):
            right = self.parse_and()
            left = BinaryExpr(left.line, 'either', left, right)
        return left
    
    def parse_and(self) -> ASTNode:
        left = self.parse_equality()
        while self.match(TokenType.ALSO):
            right = self.parse_equality()
            left = BinaryExpr(left.line, 'also', left, right)
        return left
    
    def parse_equality(self) -> ASTNode:
        left = self.parse_comparison()
        while self.match(TokenType.EQUALS, TokenType.DIFFERS):
            operator = 'equals' if self.previous().type == TokenType.EQUALS else 'differs'
            right = self.parse_comparison()
            left = BinaryExpr(left.line, operator, left, right)
        return left
    
    def parse_comparison(self) -> ASTNode:
        left = self.parse_shift()
        while True:
            if self.match(TokenType.LESS, TokenType.MORE, TokenType.ATMOST, TokenType.ATLEAST):
                operator = self.previous().value
                right = self.parse_shift()
                left = BinaryExpr(left.line, operator, left, right)
            elif self.match(TokenType.THROUGH):
                # `x through xs` — membership, as in parser.ts
                right = self.parse_shift()
                left = BinaryExpr(left.line, 'in', left, right)
            else:
                return left

    def parse_shift(self) -> ASTNode:
        left = self.parse_term()
        while self.match(TokenType.SHL, TokenType.SHR):
            operator = self.previous().value
            right = self.parse_term()
            left = BinaryExpr(left.line, operator, left, right)
        return left
    
    def parse_term(self) -> ASTNode:
        left = self.parse_factor()
        while self.match(TokenType.PLUS, TokenType.MINUS):
            operator = self.previous().value
            right = self.parse_factor()
            left = BinaryExpr(left.line, operator, left, right)
        return left
    
    def parse_factor(self) -> ASTNode:
        left = self.parse_power()
        while self.match(TokenType.STAR, TokenType.SLASH, TokenType.PERCENT):
            operator = self.previous().value
            right = self.parse_power()
            left = BinaryExpr(left.line, operator, left, right)
        return left
    
    def parse_power(self) -> ASTNode:
        left = self.parse_unary()
        while self.match(TokenType.CARET):
            right = self.parse_unary()
            left = BinaryExpr(left.line, '^', left, right)
        return left
    
    def parse_unary(self) -> ASTNode:
        if self.match(TokenType.MINUS, TokenType.ISNT):
            operator = self.previous().value
            operand = self.parse_unary()
            return UnaryExpr(self.previous().line, operator, operand)
        return self.parse_call()
    
    def parse_call(self) -> ASTNode:
        expr = self.parse_primary()
        
        while True:
            if self.match(TokenType.LPAREN):
                expr = self.finish_call(expr)
            elif self.match(TokenType.LBRACKET):
                expr = self.parse_index_or_slice(expr)
            elif self.match(TokenType.DOT):
                prop = self.consume(TokenType.IDENTIFIER, "Expected property name").value
                expr = MemberExpr(expr.line, expr, prop)
            elif self.match(TokenType.ARROW):
                if isinstance(expr, Identifier):
                    body = self.parse_block_statement() if self.check(TokenType.DOUBLE_COLON) else self.parse_expression()
                    expr = LambdaExpr(expr.line, [expr.name], body)
                else:
                    raise SdevError('Invalid lambda syntax', expr.line)
            else:
                break
        
        return expr
    
    def parse_index_or_slice(self, obj: ASTNode) -> ASTNode:
        # Check for slice syntax: [start:end:step] or simple index [idx]
        start = None
        end = None
        step = None
        
        if self.check(TokenType.COLON):
            # [:...] - no start
            pass
        elif not self.check(TokenType.RBRACKET):
            start = self.parse_expression()
        
        if self.match(TokenType.COLON):
            # This is a slice
            if not self.check(TokenType.COLON) and not self.check(TokenType.RBRACKET):
                end = self.parse_expression()
            if self.match(TokenType.COLON):
                if not self.check(TokenType.RBRACKET):
                    step = self.parse_expression()
            self.consume(TokenType.RBRACKET, "Expected ']'")
            return SliceExpr(obj.line, obj, start, end, step)
        else:
            self.consume(TokenType.RBRACKET, "Expected ']'")
            return IndexExpr(obj.line, obj, start)
    
    def finish_call(self, callee: ASTNode) -> ASTNode:
        args = []
        if not self.check(TokenType.RPAREN):
            args.append(self.parse_expression())
            while self.match(TokenType.COMMA):
                args.append(self.parse_expression())
        self.consume(TokenType.RPAREN, "Expected ')'")
        is_partial = isinstance(callee, Identifier) and callee.name in ('partial', 'partial_right')
        has_ph = any(isinstance(a, Identifier) and a.name == '_' for a in args)
        if has_ph:
            if is_partial:
                mapped = []
                for a in args:
                    if isinstance(a, Identifier) and a.name == '_':
                        mapped.append(DictLiteral(a.line, [(StringLiteral(a.line, '__sdev_placeholder__'), BooleanLiteral(a.line, True))]))
                    else:
                        mapped.append(a)
                return CallExpr(callee.line, callee, mapped)
            ph_params = []
            bound_args = []
            for a in args:
                if isinstance(a, Identifier) and a.name == '_':
                    pname = f'__p{len(ph_params)}'
                    ph_params.append(pname)
                    bound_args.append(Identifier(a.line, pname))
                else:
                    bound_args.append(a)
            return LambdaExpr(callee.line, ph_params, CallExpr(callee.line, callee, bound_args))
        return CallExpr(callee.line, callee, args)
    
    def parse_primary(self) -> ASTNode:
        token = self.peek()
        
        if self.match(TokenType.NUMBER):
            return NumberLiteral(token.line, float(token.value))
        
        if self.match(TokenType.STRING):
            return StringLiteral(token.line, token.value)
        
        if self.match(TokenType.YEP):
            return BooleanLiteral(token.line, True)
        
        if self.match(TokenType.NOPE):
            return BooleanLiteral(token.line, False)
        
        if self.match(TokenType.VOID):
            return NullLiteral(token.line)
        
        if self.match(TokenType.SELF):
            return SelfExpr(token.line)
        
        if self.match(TokenType.SUPER):
            # super.method() or super()
            if self.match(TokenType.DOT):
                method = self.consume(TokenType.IDENTIFIER, "Expected method name after 'super.'").value
                if self.match(TokenType.LPAREN):
                    args = []
                    if not self.check(TokenType.RPAREN):
                        args.append(self.parse_expression())
                        while self.match(TokenType.COMMA):
                            args.append(self.parse_expression())
                    self.consume(TokenType.RPAREN, "Expected ')'")
                    return SuperExpr(token.line, method, args)
                return SuperExpr(token.line, method, None)
            return SuperExpr(token.line, None, None)
        
        if self.match(TokenType.NEW):
            class_name = self.consume(TokenType.IDENTIFIER, "Expected class name").value
            self.consume(TokenType.LPAREN, "Expected '('")
            args = []
            if not self.check(TokenType.RPAREN):
                args.append(self.parse_expression())
                while self.match(TokenType.COMMA):
                    args.append(self.parse_expression())
            self.consume(TokenType.RPAREN, "Expected ')'")
            return NewExpr(token.line, class_name, args)
        
        if self.match(TokenType.AWAIT):
            expr = self.parse_unary()
            return AwaitExpr(token.line, expr)
        
        if self.match(TokenType.SPAWN):
            self.consume(TokenType.LPAREN, "Expected '('")
            exprs = []
            if not self.check(TokenType.RPAREN):
                exprs.append(self.parse_expression())
                while self.match(TokenType.COMMA):
                    exprs.append(self.parse_expression())
            self.consume(TokenType.RPAREN, "Expected ')'")
            return SpawnExpr(token.line, exprs)
        
        if self.match(TokenType.IDENTIFIER):
            return Identifier(token.line, token.value)
        
        if self.match(TokenType.LPAREN):
            exprs = []
            names = []
            is_lambda_params = True
            
            if not self.check(TokenType.RPAREN):
                expr = self.parse_expression()
                exprs.append(expr)
                if not isinstance(expr, Identifier):
                    is_lambda_params = False
                else:
                    names.append(expr.name)
                
                while self.match(TokenType.COMMA):
                    expr = self.parse_expression()
                    exprs.append(expr)
                    if not isinstance(expr, Identifier):
                        is_lambda_params = False
                    elif is_lambda_params:
                        names.append(expr.name)
            
            self.consume(TokenType.RPAREN, "Expected ')'")
            
            if self.match(TokenType.ARROW):
                if not is_lambda_params:
                    raise SdevError('Invalid lambda parameters', token.line)
                body = self.parse_block_statement() if self.check(TokenType.DOUBLE_COLON) else self.parse_expression()
                return LambdaExpr(token.line, names, body)

            if len(exprs) == 1:
                return exprs[0]
            if len(exprs) == 0:
                # Empty parens for unit/void
                return NullLiteral(token.line)
            raise SdevError('Unexpected multiple expressions', token.line)

        if self.match(TokenType.LBRACKET):
            return self.parse_array_literal(token.line)

        if self.match(TokenType.LBRACE):
            return self.parse_brace_dict_literal(token.line)

        if self.match(TokenType.DOUBLE_COLON):
            return self.parse_dict_literal(token.line)
        
        raise SdevError(f"Unexpected token: '{token.value}'", token.line, token.column)
    
    def parse_class_declaration(self) -> ClassDeclaration:
        """Parse: essence ClassName extend Parent :: methods ;; """
        essence_token = self.consume(TokenType.ESSENCE, "Expected 'essence'")
        name = self.consume(TokenType.IDENTIFIER, "Expected class name").value
        
        parent = None
        if self.match(TokenType.EXTEND):
            parent = self.consume(TokenType.IDENTIFIER, "Expected parent class name").value
        
        self.consume(TokenType.DOUBLE_COLON, "Expected '::'")
        
        methods = []
        static_methods = []
        constructor = None
        
        while not self.check(TokenType.DOUBLE_SEMI) and not self.is_at_end():
            is_static = self.match(TokenType.STATIC)
            is_private = self.match(TokenType.PRIVATE)
            
            if self.check(TokenType.CONJURE) or self.check(TokenType.FORGE):
                self.advance()
                method_name = self.consume(TokenType.IDENTIFIER, "Expected method name").value
                self.consume(TokenType.LPAREN, "Expected '('")
                
                params = []
                if not self.check(TokenType.RPAREN):
                    p = self.advance().value if self.check(TokenType.SELF) else self.consume(TokenType.IDENTIFIER, "Expected parameter").value
                    if p != 'self':
                        params.append(p)
                    while self.match(TokenType.COMMA):
                        p = self.advance().value if self.check(TokenType.SELF) else self.consume(TokenType.IDENTIFIER, "Expected parameter").value
                        if p != 'self':
                            params.append(p)
                self.consume(TokenType.RPAREN, "Expected ')'")
                
                body = self.parse_block_statement()
                method = MethodDeclaration(essence_token.line, method_name, params, body, is_private)
                
                if method_name == "init" and not is_static:
                    constructor = method
                elif is_static:
                    static_methods.append(method)
                else:
                    methods.append(method)
        
        self.consume(TokenType.DOUBLE_SEMI, "Expected ';;'")
        return ClassDeclaration(essence_token.line, name, parent, methods, static_methods, constructor)

    def _is_contextual_feature_start(self) -> bool:
        t = self.peek()
        if t.type != TokenType.IDENTIFIER or t.value not in ('feature', 'facet'):
            return False
        if self.pos + 1 >= len(self.tokens):
            return False
        nxt = self.tokens[self.pos + 1]
        if nxt.type != TokenType.IDENTIFIER or nxt.line != t.line:
            return False
        if self.pos + 2 >= len(self.tokens):
            return True
        after = self.tokens[self.pos + 2]
        if after.line != nxt.line:
            return True
        return after.type in (TokenType.DOUBLE_COLON, TokenType.EXTEND) or (
            after.type == TokenType.IDENTIFIER and after.value in ('requires', 'excludes')
        )

    def parse_feature_declaration(self) -> FeatureDeclaration:
        ftok = self.advance()
        name = self.consume(TokenType.IDENTIFIER, "Expected feature name").value
        requires = []
        excludes = []

        def parse_name_list():
            names = []
            if self.match(TokenType.LBRACKET):
                if not self.check(TokenType.RBRACKET):
                    names.append(self.consume(TokenType.IDENTIFIER, "Expected feature name").value)
                    while self.match(TokenType.COMMA):
                        if self.check(TokenType.RBRACKET):
                            break
                        names.append(self.consume(TokenType.IDENTIFIER, "Expected feature name").value)
                self.consume(TokenType.RBRACKET, "Expected ']'")
                return names
            names.append(self.consume(TokenType.IDENTIFIER, "Expected feature name").value)
            while self.match(TokenType.COMMA):
                names.append(self.consume(TokenType.IDENTIFIER, "Expected feature name").value)
            return names

        while True:
            if self.check(TokenType.IDENTIFIER) and self.peek().value == 'requires':
                self.advance()
                requires.extend(parse_name_list())
            elif self.check(TokenType.IDENTIFIER) and self.peek().value == 'excludes':
                self.advance()
                excludes.extend(parse_name_list())
            elif self.match(TokenType.EXTEND):
                requires.extend(parse_name_list())
            else:
                break

        refinements = []
        methods = []
        fields = []
        statements = []

        def push_member(st):
            if isinstance(st, RefineDeclaration):
                refinements.append(st)
            elif isinstance(st, FuncDeclaration):
                methods.append(st)
            elif isinstance(st, LetStatement):
                fields.append(st)
            else:
                statements.append(st)

        if self.match(TokenType.DOUBLE_COLON):
            while not self.check(TokenType.DOUBLE_SEMI) and not self.is_at_end():
                push_member(self.parse_statement())
            self.consume(TokenType.DOUBLE_SEMI, "Expected ';;'")
        else:
            while not self.is_at_end() and not (self.check(TokenType.IDENTIFIER) and self.peek().value == 'end') and not self.check(TokenType.DOUBLE_SEMI):
                push_member(self.parse_statement())
            if self.check(TokenType.IDENTIFIER) and self.peek().value == 'end':
                self.advance()

        return FeatureDeclaration(ftok.line, name, requires, excludes, refinements, methods, fields, statements)

    def _is_contextual_refine_start(self) -> bool:
        t = self.peek()
        if t.type != TokenType.IDENTIFIER or t.value not in ('refine', 'augment'):
            return False
        if self.pos + 1 >= len(self.tokens):
            return False
        nxt = self.tokens[self.pos + 1]
        if nxt.line != t.line:
            return False
        if nxt.type in (TokenType.CONJURE, TokenType.ESSENCE) or (nxt.type == TokenType.IDENTIFIER and nxt.value in ('essence', 'kind', 'class', 'to', 'func', 'def')):
            return self.pos + 2 < len(self.tokens) and self.tokens[self.pos + 2].type == TokenType.IDENTIFIER and self.tokens[self.pos + 2].line == t.line
        if nxt.type != TokenType.IDENTIFIER:
            return False
        if self.pos + 2 >= len(self.tokens):
            return True
        after = self.tokens[self.pos + 2]
        if after.line != nxt.line:
            return True
        if after.type == TokenType.DOUBLE_COLON:
            return True
        if after.type == TokenType.IDENTIFIER and after.value == 'with':
            return True
        if after.type == TokenType.LPAREN:
            depth = 1
            idx = self.pos + 3
            while idx < len(self.tokens) and depth > 0:
                if self.tokens[idx].type == TokenType.LPAREN:
                    depth += 1
                elif self.tokens[idx].type == TokenType.RPAREN:
                    depth -= 1
                idx += 1
            if idx >= len(self.tokens) or self.tokens[idx].line != t.line:
                return True
            return self.tokens[idx].type in (TokenType.DOUBLE_COLON, TokenType.ARROW, TokenType.FATARROW)
        return False

    def parse_refine_declaration(self) -> RefineDeclaration:
        rtok = self.advance()
        is_func_mod = False
        is_class_mod = False
        if self.match(TokenType.CONJURE) or (self.check(TokenType.IDENTIFIER) and self.peek().value in ('to', 'func', 'def')):
            if self.previous().type != TokenType.CONJURE:
                self.advance()
            is_func_mod = True
        elif self.match(TokenType.ESSENCE) or (self.check(TokenType.IDENTIFIER) and self.peek().value in ('essence', 'kind', 'class')):
            if self.previous().type != TokenType.ESSENCE:
                self.advance()
            is_class_mod = True

        target_name = self.consume(TokenType.IDENTIFIER, "Expected class or function name to refine").value
        is_fn = is_func_mod or (not is_class_mod and (self.check(TokenType.LPAREN) or (self.check(TokenType.IDENTIFIER) and self.peek().value == 'with')))
        if is_fn:
            params = []
            if self.match(TokenType.LPAREN):
                if not self.check(TokenType.RPAREN):
                    params.append(self.consume(TokenType.IDENTIFIER, "Expected parameter name").value)
                    while self.match(TokenType.COMMA):
                        params.append(self.consume(TokenType.IDENTIFIER, "Expected parameter name").value)
                self.consume(TokenType.RPAREN, "Expected ')'")
            elif self.check(TokenType.IDENTIFIER) and self.peek().value == 'with':
                self.advance()
                while self.check(TokenType.IDENTIFIER) and self.peek().line == rtok.line and not self.check(TokenType.FATARROW):
                    params.append(self.advance().value)
                    self.match(TokenType.COMMA)
            if self.match(TokenType.FATARROW):
                expr = self.parse_expression()
                body = BlockStatement(expr.line, [ReturnStatement(expr.line, expr)])
            else:
                body = self.parse_block_statement()
            return RefineDeclaration(rtok.line, target_name, True, params, [], [], body)

        self.consume(TokenType.DOUBLE_COLON, "Expected '::'")
        methods = []
        fields = []
        while not self.check(TokenType.DOUBLE_SEMI) and not self.is_at_end():
            if self.check(TokenType.CONJURE):
                self.advance()
                mname = self.consume(TokenType.IDENTIFIER, "Expected method name").value
                self.consume(TokenType.LPAREN, "Expected '('")
                mparams = []
                if not self.check(TokenType.RPAREN):
                    p = self.advance().value if self.check(TokenType.SELF) else self.consume(TokenType.IDENTIFIER, "Expected parameter").value
                    if p != 'self':
                        mparams.append(p)
                    while self.match(TokenType.COMMA):
                        p = self.advance().value if self.check(TokenType.SELF) else self.consume(TokenType.IDENTIFIER, "Expected parameter").value
                        if p != 'self':
                            mparams.append(p)
                self.consume(TokenType.RPAREN, "Expected ')'")
                mbody = self.parse_block_statement()
                methods.append(MethodDeclaration(rtok.line, mname, mparams, mbody, False))
            elif self.check(TokenType.FORGE):
                fields.append(self.parse_forge_statement())
            else:
                self.advance()
        self.consume(TokenType.DOUBLE_SEMI, "Expected ';;'")
        return RefineDeclaration(rtok.line, target_name, False, [], methods, fields, None)

    def parse_with_statement(self) -> WithStatement:
        wtok = self.advance() # 'with'
        items = []
        while True:
            expr = self.parse_expression()
            alias = None
            if self.check(TokenType.IDENTIFIER) and self.peek().value in ('as', 'alias'):
                self.advance()
                alias = self.consume(TokenType.IDENTIFIER, "Expected alias name").value
            items.append((expr, alias))
            if not self.match(TokenType.COMMA):
                break
        body = self.parse_block_statement()
        return WithStatement(wtok.line, items, body)
    
    def parse_async_declaration(self) -> AsyncFuncDeclaration:
        """Parse: async conjure name(params) :: body ;;"""
        async_token = self.consume(TokenType.ASYNC, "Expected 'async'")
        if self.check(TokenType.FORGE):
            self.consume(TokenType.FORGE, "Expected 'forge' or 'conjure' after 'async'")
        else:
            self.consume(TokenType.CONJURE, "Expected 'conjure' after 'async'")
        name = self.consume(TokenType.IDENTIFIER, "Expected function name").value
        self.consume(TokenType.LPAREN, "Expected '('")
        
        params = []
        if not self.check(TokenType.RPAREN):
            params.append(self.consume(TokenType.IDENTIFIER, "Expected parameter").value)
            while self.match(TokenType.COMMA):
                params.append(self.consume(TokenType.IDENTIFIER, "Expected parameter").value)
        self.consume(TokenType.RPAREN, "Expected ')'")
        
        body = self.parse_block_statement()
        return AsyncFuncDeclaration(async_token.line, name, params, body)
    
    def parse_array_literal(self, line: int) -> ArrayLiteral:
        elements = []
        if not self.check(TokenType.RBRACKET):
            elements.append(self.parse_expression())
            while self.match(TokenType.COMMA):
                if self.check(TokenType.RBRACKET):
                    break  # Allow trailing comma
                elements.append(self.parse_expression())
        self.consume(TokenType.RBRACKET, "Expected ']'")
        return ArrayLiteral(line, elements)
    
    def parse_brace_dict_literal(self, line: int) -> DictLiteral:
        entries = []
        if not self.check(TokenType.RBRACE):
            while True:
                if self.check(TokenType.RBRACE):
                    break
                tok = self.peek()
                if tok.type == TokenType.IDENTIFIER or tok.value in KEYWORDS:
                    self.advance()
                    key = StringLiteral(tok.line, tok.value)
                else:
                    key = self.parse_expression()
                self.consume(TokenType.COLON, "Expected ':' in object literal")
                value = self.parse_expression()
                entries.append((key, value))
                if not self.match(TokenType.COMMA):
                    break
        self.consume(TokenType.RBRACE, "Expected '}'")
        return DictLiteral(line, entries)

    def parse_dict_literal(self, line: int) -> DictLiteral:
        entries = []
        if not self.check(TokenType.DOUBLE_SEMI):
            key = self.parse_expression()
            self.consume(TokenType.COLON, "Expected ':'")
            value = self.parse_expression()
            entries.append((key, value))
            while self.match(TokenType.COMMA):
                if self.check(TokenType.DOUBLE_SEMI):
                    break  # Allow trailing comma
                key = self.parse_expression()
                self.consume(TokenType.COLON, "Expected ':'")
                value = self.parse_expression()
                entries.append((key, value))
        self.consume(TokenType.DOUBLE_SEMI, "Expected ';;'")
        return DictLiteral(line, entries)
    
    # Helper methods
    def peek(self) -> Token:
        return self.tokens[self.pos]
    
    def previous(self) -> Token:
        return self.tokens[self.pos - 1]
    
    def is_at_end(self) -> bool:
        return self.peek().type == TokenType.EOF
    
    def check(self, token_type: TokenType) -> bool:
        return not self.is_at_end() and self.peek().type == token_type
    
    def match(self, *types: TokenType) -> bool:
        for t in types:
            if self.check(t):
                self.advance()
                return True
        return False
    
    def advance(self) -> Token:
        if not self.is_at_end():
            self.pos += 1
        return self.previous()
    
    def consume(self, token_type: TokenType, message: str) -> Token:
        if self.check(token_type):
            return self.advance()
        raise SdevError(message, self.peek().line, self.peek().column)

# ============= Environment =============

class Environment:
    def __init__(self, parent: Optional['Environment'] = None):
        self.values: Dict[str, Any] = {}
        self.parent = parent
        self.fixed: Optional[set] = None
    
    def define(self, name: str, value: Any):
        self.values[name] = value

    def define_fixed(self, name: str, value: Any):
        self.values[name] = value
        if self.fixed is None:
            self.fixed = set()
        self.fixed.add(name)

    def is_fixed(self, name: str) -> bool:
        cur: Optional['Environment'] = self
        while cur is not None:
            if cur.fixed is not None and name in cur.fixed:
                return True
            cur = cur.parent
        return False
    
    def get(self, name: str, line: int = 0) -> Any:
        if name in self.values:
            return self.values[name]
        if self.parent:
            return self.parent.get(name, line)
        raise SdevError(f"Undefined variable: '{name}'", line)
    
    def set(self, name: str, value: Any, line: int = 0):
        if name in self.values:
            if self.fixed is not None and name in self.fixed:
                raise SdevError(f"Cannot reassign fixed variable '{name}'", line)
            self.values[name] = value
            return
        if self.parent:
            self.parent.set(name, value, line)
            return
        raise SdevError(f"Undefined variable: '{name}'", line)
    
    def has(self, name: str) -> bool:
        if name in self.values:
            return True
        if self.parent:
            return self.parent.has(name)
        return False

# ============= Function Types =============

@dataclass
class SdevBuiltin:
    name: str
    func: Callable
    min_args: int = 0
    max_args: int = -1  # -1 means unlimited

@dataclass
class SdevUserFunc:
    name: str
    params: List[str]
    body: BlockStatement
    closure: Environment

@dataclass
class SdevLambda:
    params: List[str]
    body: ASTNode
    closure: Environment

# ============= OOP Runtime Types =============

@dataclass
class SdevClass:
    """Runtime representation of a class"""
    name: str
    parent: Optional['SdevClass']
    methods: Dict[str, 'SdevMethod']
    static_methods: Dict[str, 'SdevMethod']
    constructor: Optional['SdevMethod']
    feature_layers: List[Dict[str, Any]] = field(default_factory=list)
    fields: Dict[str, Any] = field(default_factory=dict)

@dataclass
class SdevMethod:
    """Runtime representation of a method"""
    name: str
    params: List[str]
    body: BlockStatement
    is_private: bool
    closure: Environment

@dataclass
class SdevInstance:
    """Runtime instance of a class"""
    sdev_class: SdevClass
    fields: Dict[str, Any]

@dataclass
class SdevBoundMethod:
    """A method bound to an instance"""
    instance: SdevInstance
    method: 'SdevMethod'

# ============= Async Runtime Types =============

@dataclass
class SdevAsyncFunc:
    """Async function"""
    name: str
    params: List[str]
    body: BlockStatement
    closure: Environment

@dataclass
class SdevPromise:
    """Promise-like wrapper for async results"""
    value: Any = None
    resolved: bool = False
    error: Optional[str] = None

# ============= Data Structure Types =============

class SdevSet:
    """Set data structure"""
    def __init__(self, items=None):
        self._items = list(items) if items else []
    
    def add(self, item):
        if item not in self._items:
            self._items.append(item)
    
    def remove(self, item):
        if item in self._items:
            self._items.remove(item)
    
    def has(self, item):
        return item in self._items
    
    def size(self):
        return len(self._items)
    
    def values(self):
        return self._items.copy()
    
    def union(self, other):
        result = SdevSet(self._items)
        for item in other._items:
            result.add(item)
        return result
    
    def intersect(self, other):
        return SdevSet([x for x in self._items if x in other._items])
    
    def difference(self, other):
        return SdevSet([x for x in self._items if x not in other._items])
    
    def __repr__(self):
        return f"Set({self._items})"

class SdevMap:
    """Map/HashMap data structure"""
    def __init__(self):
        self._data = {}
    
    def set(self, key, value):
        self._data[str(key)] = value
    
    def get(self, key, default=None):
        return self._data.get(str(key), default)
    
    def has(self, key):
        return str(key) in self._data
    
    def remove(self, key):
        if str(key) in self._data:
            del self._data[str(key)]
    
    def size(self):
        return len(self._data)
    
    def keys(self):
        return list(self._data.keys())
    
    def values(self):
        return list(self._data.values())
    
    def entries(self):
        return [[k, v] for k, v in self._data.items()]
    
    def __repr__(self):
        return f"Map({self._data})"

class SdevQueue:
    """Queue (FIFO) data structure"""
    def __init__(self):
        self._items = []
    
    def enqueue(self, item):
        self._items.append(item)
    
    def dequeue(self):
        if not self._items:
            return None
        return self._items.pop(0)
    
    def peek(self):
        if not self._items:
            return None
        return self._items[0]
    
    def isEmpty(self):
        return len(self._items) == 0
    
    def size(self):
        return len(self._items)
    
    def __repr__(self):
        return f"Queue({self._items})"

class SdevStack:
    """Stack (LIFO) data structure"""
    def __init__(self):
        self._items = []
    
    def push(self, item):
        self._items.append(item)
    
    def pop(self):
        if not self._items:
            return None
        return self._items.pop()
    
    def peek(self):
        if not self._items:
            return None
        return self._items[-1]
    
    def isEmpty(self):
        return len(self._items) == 0
    
    def size(self):
        return len(self._items)
    
    def __repr__(self):
        return f"Stack({self._items})"

class SdevLinkedListNode:
    """Node for linked list"""
    def __init__(self, value):
        self.value = value
        self.next = None
        self.prev = None

class SdevLinkedList:
    """Doubly linked list data structure"""
    def __init__(self):
        self.head = None
        self.tail = None
        self._size = 0
    
    def append(self, value):
        node = SdevLinkedListNode(value)
        if not self.head:
            self.head = self.tail = node
        else:
            node.prev = self.tail
            self.tail.next = node
            self.tail = node
        self._size += 1
    
    def prepend(self, value):
        node = SdevLinkedListNode(value)
        if not self.head:
            self.head = self.tail = node
        else:
            node.next = self.head
            self.head.prev = node
            self.head = node
        self._size += 1
    
    def remove(self, value):
        current = self.head
        while current:
            if current.value == value:
                if current.prev:
                    current.prev.next = current.next
                else:
                    self.head = current.next
                if current.next:
                    current.next.prev = current.prev
                else:
                    self.tail = current.prev
                self._size -= 1
                return True
            current = current.next
        return False
    
    def toList(self):
        result = []
        current = self.head
        while current:
            result.append(current.value)
            current = current.next
        return result
    
    def size(self):
        return self._size
    
    def __repr__(self):
        return f"LinkedList({self.toList()})"

# ============= Graphics Types =============

class SdevSprite:
    """Sprite for game development"""
    def __init__(self, x=0, y=0, width=32, height=32, color="white"):
        self.x = x
        self.y = y
        self.width = width
        self.height = height
        self.color = color
        self.velocity_x = 0
        self.velocity_y = 0
        self.visible = True
        self.rotation = 0
        self.scale = 1.0
        self.tag = ""
    
    def move(self, dx, dy):
        self.x += dx
        self.y += dy
    
    def moveTo(self, x, y):
        self.x = x
        self.y = y
    
    def update(self):
        self.x += self.velocity_x
        self.y += self.velocity_y
    
    def collidesWith(self, other):
        return (self.x < other.x + other.width and
                self.x + self.width > other.x and
                self.y < other.y + other.height and
                self.y + self.height > other.y)
    
    def __repr__(self):
        return f"Sprite(x={self.x}, y={self.y}, w={self.width}, h={self.height})"

class SdevVector2:
    """2D Vector for physics and math"""
    def __init__(self, x=0, y=0):
        self.x = x
        self.y = y
    
    def add(self, other):
        return SdevVector2(self.x + other.x, self.y + other.y)
    
    def sub(self, other):
        return SdevVector2(self.x - other.x, self.y - other.y)
    
    def scale(self, scalar):
        return SdevVector2(self.x * scalar, self.y * scalar)
    
    def magnitude(self):
        return math.sqrt(self.x**2 + self.y**2)
    
    def normalize(self):
        mag = self.magnitude()
        if mag == 0:
            return SdevVector2(0, 0)
        return SdevVector2(self.x / mag, self.y / mag)
    
    def dot(self, other):
        return self.x * other.x + self.y * other.y
    
    def distance(self, other):
        return math.sqrt((self.x - other.x)**2 + (self.y - other.y)**2)
    
    def angle(self):
        return math.atan2(self.y, self.x)
    
    def rotate(self, angle):
        cos_a = math.cos(angle)
        sin_a = math.sin(angle)
        return SdevVector2(
            self.x * cos_a - self.y * sin_a,
            self.x * sin_a + self.y * cos_a
        )
    
    def __repr__(self):
        return f"Vec2({self.x}, {self.y})"

class SdevColor:
    """Color utilities"""
    @staticmethod
    def rgb(r, g, b):
        return f"rgb({int(r)},{int(g)},{int(b)})"
    
    @staticmethod
    def rgba(r, g, b, a):
        return f"rgba({int(r)},{int(g)},{int(b)},{a})"
    
    @staticmethod
    def hsl(h, s, l):
        return f"hsl({h},{s}%,{l}%)"
    
    @staticmethod
    def hex(value):
        if isinstance(value, str):
            return value if value.startswith('#') else f"#{value}"
        return f"#{value:06x}"

# ============= Interpreter =============


# ============================================================
# Bit logic, byte memory, ring buffers and the Ontological Causal Engine.
# Line-for-line port of lang/stdlib/v2/{bits,mem,oce}.sdev, identical to
# src/lang/builtins/oce.ts — keep the three in step (dual-runtime parity).
# Integer semantics follow SDEV v2: `/` truncates toward zero and `%` keeps
# the sign of the dividend. An arena is a plain list of 0..255 numbers.
# ============================================================
_OCE_NONE = 65535
_OCE_OSG = 49152
_OCE_FIRED = 4096
_OCE_LOG = 63488
_OCE_SANDBOX = 57344

def _o_tdiv(a, b):
    if b == 0:
        raise ZeroDivisionError('division by zero')
    q = abs(a) // abs(b)
    return q if (a < 0) == (b < 0) else -q

def _o_tmod(a, b):
    return a - _o_tdiv(a, b) * b

def _o_int(v):
    if isinstance(v, bool):
        return 1 if v else 0
    try:
        return int(v)
    except (TypeError, ValueError):
        return 0

def bits_shl(val, shift):
    v = val
    for _ in range(max(0, shift)):
        v *= 2
    return v

def bits_shr(val, shift):
    v = val
    for _ in range(max(0, shift)):
        v = _o_tdiv(v, 2)
    return v

def bits_test(val, pos):
    return _o_tmod(_o_tdiv(val, bits_shl(1, pos)), 2)

def bits_popcount(val):
    v, c = val, 0
    while v > 0:
        c += _o_tmod(v, 2)
        v = _o_tdiv(v, 2)
    return c

def bits_to_hex(val):
    if val == 0:
        return '0'
    hx, out, v = '0123456789abcdef', '', val
    while v > 0:
        out = hx[_o_tmod(v, 16)] + out
        v = _o_tdiv(v, 16)
    return out

def bits_from_hex(s):
    v = 0
    for ch in s:
        c, d = ord(ch), 0
        if 48 <= c <= 57: d = c - 48
        if 97 <= c <= 102: d = c - 87
        if 65 <= c <= 70: d = c - 55
        v = v * 16 + d
    return v

def _o_bitloop(a, b, mode):
    x, y, out, place = a, b, 0, 1
    while (x > 0 and y > 0) if mode == 'and' else (x > 0 or y > 0):
        bx, by = _o_tmod(x, 2), _o_tmod(y, 2)
        if mode == 'and': hit = bx == 1 and by == 1
        elif mode == 'or': hit = bx == 1 or by == 1
        else: hit = bx != by
        if hit:
            out += place
        x, y, place = _o_tdiv(x, 2), _o_tdiv(y, 2), place * 2
    return out

def bits_and(a, b): return _o_bitloop(a, b, 'and')
def bits_or(a, b): return _o_bitloop(a, b, 'or')
def bits_xor(a, b): return _o_bitloop(a, b, 'xor')

def bits_not_n(val, width):
    full = bits_shl(1, width) - 1
    return full - bits_and(val, full)

def floor_div(a, b):
    q = _o_tdiv(a, b)
    if q * b != a and (a < 0) != (b < 0):
        q -= 1
    return q

def floor_mod(a, b): return a - floor_div(a, b) * b
def wrap_u8(v): return floor_mod(v, 256)
def wrap_u16(v): return floor_mod(v, 65536)
def wrap_i16(v):
    u = floor_mod(v, 65536)
    return u - 65536 if u >= 32768 else u

def mem_arena(size): return [0] * size
def mem_put_u8(m, a, v):
    m[a] = wrap_u8(v); return 0
def mem_get_u8(m, a): return m[a]
def mem_put_u16(m, a, v):
    u = wrap_u16(v); m[a] = u % 256; m[a + 1] = u // 256; return 0
def mem_get_u16(m, a): return m[a] + m[a + 1] * 256
def mem_put_i16(m, a, v): return mem_put_u16(m, a, wrap_i16(v))
def mem_get_i16(m, a):
    u = m[a] + m[a + 1] * 256
    return u - 65536 if u >= 32768 else u
def mem_fill_list(m, a, count, v):
    for i in range(count):
        m[a + i] = wrap_u8(v)
    return 0
def mem_copy_list(dst, da, src, sa, count):
    if da > sa:
        for i in range(count - 1, -1, -1):
            dst[da + i] = src[sa + i]
    else:
        for i in range(count):
            dst[da + i] = src[sa + i]
    return 0
def mem_equal(a, aa, b, ba, count):
    for i in range(count):
        if a[aa + i] != b[ba + i]:
            return 0
    return 1
def mem_clone(m): return list(m)
def mem_hex(m, a, count):
    hx = '0123456789abcdef'
    return ' '.join(hx[m[a + i] // 16] + hx[m[a + i] % 16] for i in range(count))

def ring_create(cap):
    r = [0] * (cap + 3); r[0] = cap; return r
def ring_push(r, v):
    cap = r[0]; slot = _o_tmod(r[1] + r[2], cap)
    if r[2] < cap: r[2] += 1
    else: r[1] = _o_tmod(r[1] + 1, cap)
    r[slot + 3] = v
    return 0
def ring_len(r): return r[2]
def ring_get(r, i): return r[_o_tmod(r[1] + i, r[0]) + 3]
def ring_pop_oldest(r):
    v = r[r[1] + 3]; r[1] = _o_tmod(r[1] + 1, r[0]); r[2] -= 1; return v

_OCE_OP_NAMES = ['NOP_FREE', 'PROP_EQ', 'PROP_GT', 'PROP_LT', 'BIT_AND', 'LOGIC_XOR', 'TEMPORAL_SEQ', 'MUTATE_ADD', 'MUTATE_SET', 'MUTATE_MUL_SHIFT', 'CAUSAL_IMPLIES', 'EXCEPTION_UNLESS', 'SANDBOX_FORK', 'DIFF_INTERRUPT', 'SPAWN_LATENT', 'EXT_QUERY_PTR']
def oce_op_name(op): return '?' if op < 0 or op > 15 else _OCE_OP_NAMES[op]
def oce_create():
    m = mem_arena(65536)
    mem_put_u16(m, 0, 3297); mem_put_u16(m, 2, 0); mem_put_u16(m, 4, 1); mem_put_u16(m, 10, 0)
    mem_put_u8(m, 12, 8); mem_put_u8(m, 14, 8)
    return m
def oce_node_count(m): return mem_get_u16(m, 2)
def oce_entity_count(m): return mem_get_u16(m, 4)
def oce_tick(m): return mem_get_u16(m, 10)
def oce_contradictions(m): return mem_get_u16(m, 18)
def oce_repairs(m): return mem_get_u16(m, 20)
def oce_osg_base(): return _OCE_OSG
def oce_tolerance(m): return mem_get_u16(m, 22)
def oce_set_tolerance(m, tol):
    v = max(0, min(32767, _o_int(tol))); mem_put_u16(m, 22, v); return v
def _o_within_tol(m, a, b): return abs(a - b) <= mem_get_u16(m, 22)
def oce_slot_base(slot): return _OCE_SANDBOX + slot * 1024
def oce_prop_addr(base, e, p): return base + e * 32 + p * 2
def oce_get(m, e, p): return mem_get_i16(m, oce_prop_addr(_OCE_OSG, e, p))
def oce_set(m, e, p, v): return mem_put_i16(m, oce_prop_addr(_OCE_OSG, e, p), v)
def oce_entity(m):
    n = mem_get_u16(m, 4)
    if n >= 32: return -1
    mem_put_u16(m, 4, n + 1); return n
def oce_medium(m, p, v): return oce_set(m, 0, p, v)
def oce_node_addr(i): return 16384 + i * 12
def oce_n_op(m, i): return m[16384 + i * 12 + 2]
def oce_n_conf(m, i): return m[16384 + i * 12 + 3]
def oce_n_a(m, i): return mem_get_u16(m, 16384 + i * 12 + 4)
def oce_n_b(m, i): return mem_get_u16(m, 16384 + i * 12 + 6)
def oce_n_out(m, i): return mem_get_u16(m, 16384 + i * 12 + 8)
def oce_n_delta(m, i): return mem_get_i16(m, 16384 + i * 12 + 10)
def oce_set_conf(m, i, c):
    v = max(0, min(255, c)); m[16384 + i * 12 + 3] = v; return v
def oce_alloc(m, op, conf, a, b, out, delta):
    n = mem_get_u16(m, 2); found = -1
    for i in range(n):
        if m[16384 + i * 12 + 2] == 0:
            found = i; break
    if found < 0:
        if n >= 2730: return -1
        found = n; mem_put_u16(m, 2, n + 1)
    at = 16384 + found * 12
    mem_put_u16(m, at, at); m[at + 2] = op; m[at + 3] = conf
    mem_put_u16(m, at + 4, a); mem_put_u16(m, at + 6, b); mem_put_u16(m, at + 8, out); mem_put_i16(m, at + 10, delta)
    return found
def oce_free(m, i):
    mem_fill_list(m, 16384 + i * 12, 12, 0); return 0
def oce_live_nodes(m):
    return sum(1 for i in range(mem_get_u16(m, 2)) if m[16384 + i * 12 + 2] != 0)
def oce_mdl_bits(m): return oce_live_nodes(m) * 96
def oce_add_axiom(m, guard, target, a, b, delta, specialized, conf):
    guard = [_o_int(g) for g in guard]
    g = _OCE_NONE
    if len(guard) > 0:
        g = oce_alloc(m, guard[0], 255, guard[1], guard[2], _OCE_NONE, guard[3])
    mu = oce_alloc(m, 7, 255, a, b, target, delta)
    return oce_alloc(m, 10, conf, g, specialized, mu, target)
def oce_add_exception(m, parent, guard, special):
    guard = [_o_int(g) for g in guard]
    g = oce_alloc(m, guard[0], 255, guard[1], guard[2], _OCE_NONE, guard[3])
    return oce_alloc(m, 11, 255, parent, g, special, 0)
def _o_rhs(m, base, b): return 0 if b == _OCE_NONE else mem_get_i16(m, base + b * 2)
def oce_guard_holds(m, base, e, g):
    cur = g
    while cur != _OCE_NONE:
        op = oce_n_op(m, cur)
        lhs = mem_get_i16(m, base + e * 32 + oce_n_a(m, cur) * 2)
        rhs = _o_rhs(m, base, oce_n_b(m, cur)) + oce_n_delta(m, cur)
        if op == 1 and lhs != rhs: return 0
        if op == 2 and not (lhs > rhs): return 0
        if op == 3 and not (lhs < rhs): return 0
        if op == 4 and bits_and(wrap_u16(lhs), wrap_u16(rhs)) == 0: return 0
        if op == 5 and lhs == rhs: return 0
        cur = oce_n_out(m, cur)
    return 1
def _o_contribution(m, base, e, h):
    mu = oce_n_out(m, h); row = base + e * 32; tgt = oce_n_out(m, mu)
    v = mem_get_i16(m, row + oce_n_a(m, mu) * 2) + oce_n_delta(m, mu)
    if oce_n_b(m, mu) != _OCE_NONE:
        v += mem_get_i16(m, row + oce_n_b(m, mu) * 2)
    return v - mem_get_i16(m, row + tgt * 2)
def _o_resolve(m, base, e, h):
    for i in range(mem_get_u16(m, 2)):
        if oce_n_op(m, i) == 11 and oce_n_a(m, i) == h and oce_guard_holds(m, base, e, oce_n_b(m, i)):
            return oce_n_out(m, i)
    return h
def oce_step(m, src, dst, record):
    ents = mem_get_u16(m, 4)
    mem_copy_list(m, dst, m, src, ents * 32)
    if record:
        mem_fill_list(m, _OCE_FIRED, 1024, 0)
    n = mem_get_u16(m, 2)
    for e in range(1, ents):
        for h in range(n):
            if oce_n_op(m, h) == 10 and oce_n_b(m, h) == 0 and oce_guard_holds(m, src, e, oce_n_a(m, h)):
                use = _o_resolve(m, src, e, h)
                tgt = oce_n_delta(m, use)
                at = dst + e * 32 + tgt * 2
                mem_put_i16(m, at, mem_get_i16(m, at) + _o_contribution(m, src, e, use))
                if record:
                    mem_put_u16(m, _OCE_FIRED + e * 32 + tgt * 2, use + 1)
    return dst
def oce_predict(m): return oce_step(m, _OCE_OSG, _OCE_SANDBOX, 1)
def oce_predicted(m, e, p): return mem_get_i16(m, oce_prop_addr(_OCE_SANDBOX, e, p))
def _o_log(m, kind, p, h, e, residual, src):
    head = mem_get_u16(m, 6); at = _OCE_LOG + head * 64
    m[at] = kind; m[at + 1] = p
    mem_put_u16(m, at + 2, h); mem_put_u16(m, at + 4, e); mem_put_i16(m, at + 6, residual)
    mem_copy_list(m, at + 8, m, src + e * 32, 32)
    mem_put_u16(m, 6, (head + 1) % 32)
    if mem_get_u16(m, 8) < 32:
        mem_put_u16(m, 8, mem_get_u16(m, 8) + 1)
    return at
def oce_log_count(m): return mem_get_u16(m, 8)
def _o_find_guard(m, pos, neg, medium):
    for s in range(16):
        mv = mem_get_i16(m, medium + s * 2)
        for op in (3, 2):
            ok = True
            for a in pos:
                v = mem_get_i16(m, a + s * 2)
                if (op == 3 and not (v < mv)) or (op == 2 and not (v > mv)):
                    ok = False; break
            if ok:
                for a in neg:
                    v = mem_get_i16(m, a + s * 2)
                    if (op == 3 and v < mv) or (op == 2 and v > mv):
                        ok = False; break
            if ok and mv != 0:
                return [op, s, s, 0]
    for s in range(16):
        want = mem_get_i16(m, pos[0] + s * 2)
        ok = all(mem_get_i16(m, a + s * 2) == want for a in pos) and all(mem_get_i16(m, a + s * 2) != want for a in neg)
        if ok:
            return [1, s, _OCE_NONE, want]
    return []
def _o_spawn_latent(m, pos_e):
    slot = m[12]
    if slot > 15: return []
    m[12] = slot + 1
    oce_alloc(m, 14, 255, slot, _OCE_NONE, _OCE_NONE, 0)
    for e in pos_e:
        oce_set(m, e, slot, 1)
    return [1, slot, _OCE_NONE, 1]
def _o_candidates(m, row, p, d):
    out = [[p, q, 0] for q in range(16) if q != p and d != 0 and mem_get_i16(m, row + q * 2) == d]
    if mem_get_u16(m, 22) > 0 and len(out) == 0:
        out = [[p, q, 0] for q in range(16) if q != p and d != 0 and _o_within_tol(m, mem_get_i16(m, row + q * 2), d)]
    out.append([p, _OCE_NONE, d])
    return out
def _o_cand_value(m, row, c):
    v = mem_get_i16(m, row + c[0] * 2) + c[2]
    if c[1] != _OCE_NONE:
        v += mem_get_i16(m, row + c[1] * 2)
    return v - mem_get_i16(m, row + c[0] * 2)
def _o_log_successes(m, h, neg):
    out = list(neg)
    for k in range(mem_get_u16(m, 8)):
        at = _OCE_LOG + k * 64
        if m[at] == 1 and mem_get_u16(m, at + 2) == h:
            out.append(at + 8)
    return out
def _o_repair_fired(m, obs, e, p, h, residual):
    src = _OCE_OSG; ents = mem_get_u16(m, 4)
    change = obs[e][p] - oce_get(m, e, p)
    _o_log(m, 2, p, h, e, residual, src)
    if oce_n_b(m, h) == 1:
        oce_set_conf(m, h, oce_n_conf(m, h) - 4); return 0
    pos = [src + e * 32]; pos_e = [e]; neg = []
    for f in range(1, ents):
        if f != e and mem_get_u16(m, _OCE_FIRED + f * 32 + p * 2) == h + 1:
            right = _o_within_tol(m, obs[f][p], oce_predicted(m, f, p))
            if right:
                neg.append(src + f * 32)
            if not right and _o_within_tol(m, obs[f][p] - oce_get(m, f, p), change):
                pos.append(src + f * 32); pos_e.append(f)
    neg = _o_log_successes(m, h, neg)
    guard = _o_find_guard(m, pos, neg, src)
    if len(guard) == 0:
        guard = _o_spawn_latent(m, pos_e)
    if len(guard) == 0:
        oce_set_conf(m, h, oce_n_conf(m, h) - 4); return 0
    c = _o_candidates(m, src + e * 32, p, change)[0]
    sp = oce_add_axiom(m, [], p, c[0], c[1], c[2], 1, 8)
    oce_add_exception(m, h, guard, sp)
    mem_put_u16(m, 20, mem_get_u16(m, 20) + 1)
    return 1
def _o_split(m, obs, p, c, want_pos):
    out = []
    for f in range(1, mem_get_u16(m, 4)):
        need = obs[f][p] - oce_predicted(m, f, p)
        if _o_within_tol(m, _o_cand_value(m, _OCE_OSG + f * 32, c), need) == want_pos:
            out.append(_OCE_OSG + f * 32)
    return out
def _o_repair_new(m, obs, e, p, residual):
    src = _OCE_OSG; ents = mem_get_u16(m, 4)
    _o_log(m, 2, p, _OCE_NONE, e, residual, src)
    cands = _o_candidates(m, src + e * 32, p, residual)
    found = False; best_guard = []; best = cands[-1]
    for c in cands:
        pos = _o_split(m, obs, p, c, True); neg = _o_split(m, obs, p, c, False)
        if len(neg) == 0:
            found, best_guard, best = True, [], c; break
        g = _o_find_guard(m, pos, neg, src)
        if len(g) > 0:
            found, best_guard, best = True, g, c; break
    if not found:
        pos_e = [e]
        for f in range(1, ents):
            need = obs[f][p] - oce_predicted(m, f, p)
            if f != e and need != 0 and _o_cand_value(m, src + f * 32, best) == need:
                pos_e.append(f)
        best_guard = _o_spawn_latent(m, pos_e)
        found = len(best_guard) > 0
    if not found:
        return 0
    oce_add_axiom(m, best_guard, p, best[0], best[1], best[2], 0, 8)
    mem_put_u16(m, 20, mem_get_u16(m, 20) + 1)
    return 1
def oce_repair(m, obs, e, p):
    residual = obs[e][p] - oce_predicted(m, e, p)
    fired = mem_get_u16(m, _OCE_FIRED + e * 32 + p * 2)
    mem_put_u16(m, 18, mem_get_u16(m, 18) + 1)
    if fired == 0:
        return _o_repair_new(m, obs, e, p, residual)
    return _o_repair_fired(m, obs, e, p, fired - 1, residual)
def oce_prune(m):
    n = mem_get_u16(m, 2); freed = 0
    for h in range(n):
        if oce_n_op(m, h) == 10 and oce_n_conf(m, h) == 0:
            g = oce_n_a(m, h)
            while g != _OCE_NONE:
                nxt = oce_n_out(m, g); oce_free(m, g); freed += 1; g = nxt
            oce_free(m, oce_n_out(m, h)); oce_free(m, h); freed += 2
            for i in range(n):
                if oce_n_op(m, i) == 11 and (oce_n_a(m, i) == h or oce_n_out(m, i) == h):
                    oce_free(m, oce_n_b(m, i)); oce_free(m, i); freed += 2
    return freed
def oce_observe(m, obs):
    obs = [[_o_int(v) for v in row] for row in obs]
    ents = mem_get_u16(m, 4); vis = m[14]; errors = 0
    if mem_get_u16(m, 10) > 0:
        rounds = 0; again = True
        while again and rounds < 12:
            again = False; oce_predict(m)
            for e in range(1, ents):
                for p in range(vis):
                    if not _o_within_tol(m, obs[e][p], oce_predicted(m, e, p)):
                        errors += 1; oce_repair(m, obs, e, p); again = True; break
                if again:
                    break
            rounds += 1
        for e in range(1, ents):
            for p in range(vis):
                fired = mem_get_u16(m, _OCE_FIRED + e * 32 + p * 2)
                if fired != 0 and _o_within_tol(m, obs[e][p], oce_predicted(m, e, p)):
                    oce_set_conf(m, fired - 1, oce_n_conf(m, fired - 1) + 1)
                    if mem_get_u16(m, 10) % 4 == 0:
                        _o_log(m, 1, p, fired - 1, e, 0, _OCE_OSG)
        oce_prune(m)
    for e in range(1, ents):
        for p in range(vis):
            oce_set(m, e, p, obs[e][p])
    mem_put_u16(m, 10, mem_get_u16(m, 10) + 1)
    mem_put_u16(m, 16, errors)
    oce_predict(m)
    return errors
def oce_intervene(m, e, p, v):
    oce_set(m, e, p, v); oce_predict(m); return v
def oce_imagine(m, e, p, v, ticks):
    ents = mem_get_u16(m, 4); a = oce_slot_base(1); b = oce_slot_base(2)
    mem_copy_list(m, a, m, _OCE_OSG, ents * 32)
    mem_put_i16(m, oce_prop_addr(a, e, p), v)
    for _ in range(ticks):
        oce_step(m, a, b, 0); mem_copy_list(m, a, m, b, ents * 32)
    return a
def oce_imagined(m, e, p): return mem_get_i16(m, oce_prop_addr(_OCE_SANDBOX + 1024, e, p))
def oce_counterfactual_delta(m, e, p, v, target_e, target_p, ticks):
    ents = mem_get_u16(m, 4); f_slot = oce_slot_base(3); tmp = oce_slot_base(2)
    mem_copy_list(m, f_slot, m, _OCE_OSG, ents * 32)
    for _ in range(ticks):
        oce_step(m, f_slot, tmp, 0); mem_copy_list(m, f_slot, m, tmp, ents * 32)
    factual = mem_get_i16(m, oce_prop_addr(f_slot, target_e, target_p))
    oce_imagine(m, e, p, v, ticks)
    return oce_imagined(m, target_e, target_p) - factual
def oce_ext_create(): return {}
def oce_ext_store(ext, sector, offset, v):
    ext[f'{sector}:{offset}'] = v; return v
def oce_ext_query(ext, sector, offset, fallback):
    return ext.get(f'{sector}:{offset}', fallback)
def oce_ext_load(m, ext, sector, offset, e, p):
    v = _o_int(oce_ext_query(ext, sector, offset, 0))
    oce_alloc(m, 15, 1, sector, offset, e * 16 + p, 0)
    oce_set(m, e, p, v)
    return v
def _o_pname(names, p):
    if p == _OCE_NONE: return '0'
    if p < len(names): return str(names[p])
    return f'latent_{p - 7}'
def _o_guard_text(m, names, g):
    if g == _OCE_NONE: return 'always'
    parts = []; cur = g
    while cur != _OCE_NONE:
        op = oce_n_op(m, cur)
        sym = ' > ' if op == 2 else ' < ' if op == 3 else ' == '
        rhs = str(oce_n_delta(m, cur))
        if oce_n_b(m, cur) != _OCE_NONE:
            rhs = 'medium.' + _o_pname(names, oce_n_b(m, cur))
        parts.append(_o_pname(names, oce_n_a(m, cur)) + sym + rhs)
        cur = oce_n_out(m, cur)
    return ' and '.join(parts)
def _o_mut_text(m, names, h):
    mu = oce_n_out(m, h); t = _o_pname(names, oce_n_out(m, mu))
    if oce_n_b(m, mu) != _OCE_NONE:
        return t + ' += ' + _o_pname(names, oce_n_b(m, mu))
    return t + ' += ' + str(oce_n_delta(m, mu))
def oce_describe(m, names):
    names = list(names)
    out = ''; n = mem_get_u16(m, 2)
    for h in range(n):
        if oce_n_op(m, h) == 10 and oce_n_b(m, h) == 0:
            out += f'law {h} [confidence {oce_n_conf(m, h)}]: if {_o_guard_text(m, names, oce_n_a(m, h))} then {_o_mut_text(m, names, h)}\n'
            for i in range(n):
                if oce_n_op(m, i) == 11 and oce_n_a(m, i) == h:
                    out += f'  unless {_o_guard_text(m, names, oce_n_b(m, i))} then {_o_mut_text(m, names, oce_n_out(m, i))}\n'
    return out
def oce_why(m, e, p, names):
    names = list(names)
    parts = []; n = mem_get_u16(m, 2)
    for h in range(n):
        if oce_n_op(m, h) == 10 and oce_n_b(m, h) == 0 and oce_guard_holds(m, _OCE_OSG, e, oce_n_a(m, h)):
            use = _o_resolve(m, _OCE_OSG, e, h)
            if oce_n_delta(m, use) == p:
                if use == h:
                    parts.append(f'law {h}: if {_o_guard_text(m, names, oce_n_a(m, h))} then {_o_mut_text(m, names, h)}')
                else:
                    exc_g = _OCE_NONE
                    for i in range(n):
                        if oce_n_op(m, i) == 11 and oce_n_a(m, i) == h and oce_n_out(m, i) == use:
                            exc_g = oce_n_b(m, i)
                    parts.append(f'law {h} overridden by unless {_o_guard_text(m, names, exc_g)} then {_o_mut_text(m, names, use)}')
    if not parts:
        return f'inertia: {_o_pname(names, p)} stays {oce_get(m, e, p)}'
    return '; '.join(parts)
def oce_motifs(text, threshold):
    seq = list(str(text).encode('utf-8')); rules = []; nxt = 256
    while True:
        counts = {}; best_n = 0; ba = bb = 0
        for i in range(len(seq) - 1):
            k = (seq[i], seq[i + 1]); c = counts.get(k, 0) + 1; counts[k] = c
            if c > best_n:
                best_n, ba, bb = c, seq[i], seq[i + 1]
        if best_n < threshold:
            break
        out = []; i = 0
        while i < len(seq):
            if i < len(seq) - 1 and seq[i] == ba and seq[i + 1] == bb:
                out.append(nxt); i += 2
            else:
                out.append(seq[i]); i += 1
        rules += [nxt, ba, bb]; seq = out; nxt += 1
    return [seq, rules]
def oce_motif_expand(rules, sym):
    rules = [_o_int(r) for r in rules]; sym = _o_int(sym)
    if sym < 256: return chr(sym)
    for i in range(0, len(rules), 3):
        if rules[i] == sym:
            return oce_motif_expand(rules, rules[i + 1]) + oce_motif_expand(rules, rules[i + 2])
    return ''
def oce_sequence_rule(xs):
    xs = [_o_int(x) for x in xs]
    n = len(xs)
    if n < 2: return ['none']
    if all(x == xs[0] for x in xs): return ['const', xs[0]]
    d = xs[1] - xs[0]
    if all(xs[i] - xs[i - 1] == d for i in range(2, n)): return ['add', d]
    if xs[0] != 0:
        r = _o_tdiv(xs[1], xs[0])
        if all(xs[i] == xs[i - 1] * r for i in range(1, n)): return ['mul', r]
    if n >= 3 and all(xs[i] == xs[i - 1] + xs[i - 2] for i in range(2, n)): return ['fib']
    return ['none']
def oce_sequence_next(xs, rule):
    xs = [_o_int(x) for x in xs]
    n = len(xs); tag = rule[0] if rule else None
    if tag == 'const': return _o_int(rule[1])
    if tag == 'add': return xs[n - 1] + _o_int(rule[1])
    if tag == 'mul': return xs[n - 1] * _o_int(rule[1])
    if tag == 'fib': return xs[n - 1] + xs[n - 2]
    return 0
def oce_ca_rule(rows):
    rows = [[_o_int(c) for c in row] for row in rows]
    table = [-1] * 8
    for r in range(len(rows) - 1):
        a, b = rows[r], rows[r + 1]; w = len(a)
        for i in range(w):
            k = a[(i + w - 1) % w] * 4 + a[i] * 2 + a[(i + 1) % w]
            if table[k] >= 0 and table[k] != b[i]: return -1
            table[k] = b[i]
    rule = 0
    for k in range(7, -1, -1):
        rule = rule * 2 + max(0, table[k])
    return rule
def oce_ca_step(row, rule):
    row = [_o_int(c) for c in row]
    w = len(row)
    return [bits_test(rule, row[(i + w - 1) % w] * 4 + row[i] * 2 + row[(i + 1) % w]) for i in range(w)]

_OCE_TABLE = [
    ('bits_shl', bits_shl, 2), ('bits_shr', bits_shr, 2), ('bits_test', bits_test, 2), ('bits_popcount', bits_popcount, 1),
    ('bits_to_hex', bits_to_hex, 1), ('bits_from_hex', bits_from_hex, 1), ('bits_and', bits_and, 2), ('bits_or', bits_or, 2),
    ('bits_xor', bits_xor, 2), ('bits_not_n', bits_not_n, 2), ('floor_div', floor_div, 2), ('floor_mod', floor_mod, 2),
    ('wrap_u8', wrap_u8, 1), ('wrap_u16', wrap_u16, 1), ('wrap_i16', wrap_i16, 1),
    ('mem_arena', mem_arena, 1), ('mem_put_u8', mem_put_u8, 3), ('mem_get_u8', mem_get_u8, 2), ('mem_put_u16', mem_put_u16, 3),
    ('mem_get_u16', mem_get_u16, 2), ('mem_put_i16', mem_put_i16, 3), ('mem_get_i16', mem_get_i16, 2), ('mem_equal', mem_equal, 5),
    ('mem_clone', mem_clone, 1), ('mem_hex', mem_hex, 3),
    ('ring_create', ring_create, 1), ('ring_push', ring_push, 2), ('ring_len', ring_len, 1), ('ring_get', ring_get, 2), ('ring_pop_oldest', ring_pop_oldest, 1),
    ('oce_op_name', oce_op_name, 1), ('oce_create', oce_create, 0), ('oce_node_count', oce_node_count, 1), ('oce_entity_count', oce_entity_count, 1),
    ('oce_tick', oce_tick, 1), ('oce_contradictions', oce_contradictions, 1), ('oce_repairs', oce_repairs, 1),
    ('oce_tolerance', oce_tolerance, 1), ('oce_set_tolerance', oce_set_tolerance, 2), ('oce_osg_base', oce_osg_base, 0),
    ('oce_slot_base', oce_slot_base, 1), ('oce_prop_addr', oce_prop_addr, 3), ('oce_get', oce_get, 3), ('oce_set', oce_set, 4),
    ('oce_entity', oce_entity, 1), ('oce_medium', oce_medium, 3), ('oce_node_addr', oce_node_addr, 1),
    ('oce_n_op', oce_n_op, 2), ('oce_n_conf', oce_n_conf, 2), ('oce_n_a', oce_n_a, 2), ('oce_n_b', oce_n_b, 2), ('oce_n_out', oce_n_out, 2), ('oce_n_delta', oce_n_delta, 2),
    ('oce_set_conf', oce_set_conf, 3), ('oce_alloc', oce_alloc, 7), ('oce_free', oce_free, 2), ('oce_live_nodes', oce_live_nodes, 1),
    ('oce_mdl_bits', oce_mdl_bits, 1), ('oce_add_axiom', oce_add_axiom, 8), ('oce_add_exception', oce_add_exception, 4),
    ('oce_guard_holds', oce_guard_holds, 4), ('oce_step', oce_step, 4), ('oce_predict', oce_predict, 1), ('oce_predicted', oce_predicted, 3),
    ('oce_log_count', oce_log_count, 1), ('oce_repair', oce_repair, 4), ('oce_prune', oce_prune, 1), ('oce_observe', oce_observe, 2),
    ('oce_intervene', oce_intervene, 4), ('oce_imagine', oce_imagine, 5), ('oce_imagined', oce_imagined, 3),
    ('oce_counterfactual_delta', oce_counterfactual_delta, 7),
    ('oce_ext_create', oce_ext_create, 0), ('oce_ext_store', oce_ext_store, 4), ('oce_ext_query', oce_ext_query, 4), ('oce_ext_load', oce_ext_load, 6),
    ('oce_describe', oce_describe, 2), ('oce_why', oce_why, 4), ('oce_motifs', oce_motifs, 2), ('oce_motif_expand', oce_motif_expand, 2),
    ('oce_sequence_rule', oce_sequence_rule, 1), ('oce_sequence_next', oce_sequence_next, 2), ('oce_ca_rule', oce_ca_rule, 1), ('oce_ca_step', oce_ca_step, 2),
]
OCE_BUILTIN_NAMES = [n for n, _, _ in _OCE_TABLE] + ['mem_fill', 'mem_copy']

def _o_norm(v):
    if isinstance(v, bool):
        return 1 if v else 0
    if isinstance(v, float) and v.is_integer():
        return int(v)
    if isinstance(v, float):
        return int(v)
    return v

def _register_oce(builtins):
    def wrap(name, impl):
        def call(args, line):
            try:
                return impl(*[_o_norm(a) for a in args])
            except SdevError:
                raise
            except Exception as e:
                raise SdevError(f'{name}(): {e}', line)
        return call
    for name, impl, arity in _OCE_TABLE:
        builtins[name] = SdevBuiltin(name, wrap(name, impl), arity, arity)
    builtins['mem_fill'] = SdevBuiltin('mem_fill', wrap('mem_fill', mem_fill_list), 4, 4)
    builtins['mem_copy'] = SdevBuiltin('mem_copy', wrap('mem_copy', mem_copy_list), 5, 5)

# ============= Strided N-D Tensor Engine =============
# Line-for-line port of lang/stdlib/v2/tensor.sdev and src/lang/builtins/tensor.ts.
# Uses exact 8-lane pairwise IEEE-754 reductions matching Seed VM (`BITS 11`).

class _SdevTensor:
    __slots__ = ('shape', 'strides', 'offset', 'buf', 'is_contig')
    def __init__(self, shape, strides, offset, buf, is_contig):
        self.shape = shape
        self.strides = strides
        self.offset = offset
        self.buf = buf
        self.is_contig = is_contig
    def __repr__(self):
        return tensor_format(self)

def _tn_int(v, label='integer'):
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise ValueError(f'expected {label}, got {v}')
    if isinstance(v, float):
        if not math.isfinite(v) or int(v) != v:
            raise ValueError(f'expected {label}, got {v}')
        return int(v)
    return v

def _tn_f64(v):
    if isinstance(v, bool):
        return 1.0 if v else 0.0
    if not isinstance(v, (int, float)):
        raise ValueError(f'expected number, got {v}')
    return float(v)

def _tn_parse_shape(raw):
    if not isinstance(raw, list) or len(raw) < 1:
        raise ValueError('tensor shape cannot be empty')
    sh = []
    for x in raw:
        d = _tn_int(x, 'dimension')
        if d < 1:
            raise ValueError('tensor dimensions must be positive')
        sh.append(d)
    return sh

def _tn_shape_size(sh):
    tot = 1
    for d in sh:
        tot *= d
    return tot

def _tn_row_strides(sh):
    nd = len(sh)
    st = [1] * nd
    acc = 1
    for i in range(nd - 1, -1, -1):
        st[i] = acc
        acc *= sh[i]
    return st

def _tn_check_contig(sh, st):
    exp = 1
    for i in range(len(sh) - 1, -1, -1):
        d = sh[i]
        if d > 1:
            if st[i] != exp:
                return False
            exp *= d
    return True

def _tn_ensure(v, fn_name='tensor'):
    if isinstance(v, _SdevTensor):
        return v
    if isinstance(v, list) and len(v) == 5 and isinstance(v[0], list) and isinstance(v[1], list) and isinstance(v[3], list):
        sh = _tn_parse_shape(v[0])
        st = [_tn_int(x, 'stride') for x in v[1]]
        off = _tn_int(v[2], 'offset')
        buf = [_tn_f64(x) for x in v[3]]
        return _SdevTensor(sh, st, off, buf, _tn_check_contig(sh, st))
    raise ValueError(f'{fn_name}: expected a tensor')

def _tn_phys_at(sh, st, off, lin):
    rem = lin
    phys = off
    for i in range(len(sh) - 1, -1, -1):
        d = sh[i]
        c = rem % d
        rem = rem // d
        phys += c * st[i]
    return phys

def _tn_flat_idx(t, coords):
    if not isinstance(coords, list) or len(coords) != len(t.shape):
        raise ValueError('tensor index rank mismatch')
    phys = t.offset
    for i, d in enumerate(t.shape):
        c = _tn_int(coords[i], 'index')
        if c < 0:
            c += d
        if c < 0 or c >= d:
            raise ValueError('tensor index out of bounds')
        phys += c * t.strides[i]
    return phys

def _tn_sum8(buf, off, n):
    s0 = s1 = s2 = s3 = s4 = s5 = s6 = s7 = 0.0
    eights = n & -8
    i = 0
    while i < eights:
        p = off + i
        s0 += buf[p]; s1 += buf[p + 1]; s2 += buf[p + 2]; s3 += buf[p + 3]
        s4 += buf[p + 4]; s5 += buf[p + 5]; s6 += buf[p + 6]; s7 += buf[p + 7]
        i += 8
    fr = ((s0 + s4) + (s2 + s6)) + ((s1 + s5) + (s3 + s7))
    while i < n:
        fr += buf[off + i]
        i += 1
    return fr

def _tn_dot8(a, off_a, b, off_b, n):
    s0 = s1 = s2 = s3 = s4 = s5 = s6 = s7 = 0.0
    eights = n & -8
    i = 0
    while i < eights:
        pa = off_a + i; pb = off_b + i
        s0 += a[pa] * b[pb]; s1 += a[pa + 1] * b[pb + 1]
        s2 += a[pa + 2] * b[pb + 2]; s3 += a[pa + 3] * b[pb + 3]
        s4 += a[pa + 4] * b[pb + 4]; s5 += a[pa + 5] * b[pb + 5]
        s6 += a[pa + 6] * b[pb + 6]; s7 += a[pa + 7] * b[pb + 7]
        i += 8
    fr = ((s0 + s4) + (s2 + s6)) + ((s1 + s5) + (s3 + s7))
    while i < n:
        fr += a[off_a + i] * b[off_b + i]
        i += 1
    return fr

def tensor_create(data, shape):
    sh = _tn_parse_shape(shape)
    tot = _tn_shape_size(sh)
    if not isinstance(data, list) or len(data) != tot:
        raise ValueError('tensor_create: data size does not match shape')
    return _SdevTensor(sh, _tn_row_strides(sh), 0, [_tn_f64(x) for x in data], True)

def _tn_flatten_nested(node, sh, depth, dst):
    d = sh[depth]
    if not isinstance(node, list) or len(node) != d:
        raise ValueError('tensor_from_nested: nested list shape mismatch')
    if depth == len(sh) - 1:
        for x in node:
            dst.append(_tn_f64(x))
        return
    for x in node:
        _tn_flatten_nested(x, sh, depth + 1, dst)

def tensor_from_nested(nested, shape):
    sh = _tn_parse_shape(shape)
    dst = []
    _tn_flatten_nested(nested, sh, 0, dst)
    return _SdevTensor(sh, _tn_row_strides(sh), 0, dst, True)

def tensor_full(shape, val):
    sh = _tn_parse_shape(shape)
    return _SdevTensor(sh, _tn_row_strides(sh), 0, [_tn_f64(val)] * _tn_shape_size(sh), True)

def tensor_zeros(shape):
    return tensor_full(shape, 0.0)

def tensor_ones(shape):
    return tensor_full(shape, 1.0)

def tensor_arange(start, stop, step):
    fstart, fstop, fstep = _tn_f64(start), _tn_f64(stop), _tn_f64(step)
    if fstep == 0.0:
        raise ValueError('tensor_arange: step cannot be zero')
    n = 0; cur = fstart
    if fstep > 0.0:
        while cur < fstop:
            n += 1; cur = fstart + n * fstep
    else:
        while cur > fstop:
            n += 1; cur = fstart + n * fstep
    if n < 1:
        raise ValueError('tensor_arange: empty range')
    return _SdevTensor([n], [1], 0, [fstart + i * fstep for i in range(n)], True)

def tensor_eye(n_raw):
    n = _tn_int(n_raw, 'n')
    if n < 1:
        raise ValueError('tensor_eye: n must be positive')
    buf = [0.0] * (n * n)
    for i in range(n):
        buf[i * n + i] = 1.0
    return _SdevTensor([n, n], [n, 1], 0, buf, True)

def tensor_shape(t): return list(_tn_ensure(t, 'tensor_shape').shape)
def tensor_strides(t): return list(_tn_ensure(t, 'tensor_strides').strides)
def tensor_ndim(t): return len(_tn_ensure(t, 'tensor_ndim').shape)
def tensor_size(t): return _tn_shape_size(_tn_ensure(t, 'tensor_size').shape)
def tensor_is_contiguous(t): return 1 if _tn_ensure(t, 'tensor_is_contiguous').is_contig else 0

def tensor_get(t_raw, coords):
    t = _tn_ensure(t_raw, 'tensor_get')
    return t.buf[_tn_flat_idx(t, coords)]

def tensor_set(t_raw, coords, val):
    t = _tn_ensure(t_raw, 'tensor_set')
    t.buf[_tn_flat_idx(t, coords)] = _tn_f64(val)
    return t

def tensor_transpose(t_raw):
    t = _tn_ensure(t_raw, 'tensor_transpose')
    nsh = list(reversed(t.shape))
    nst = list(reversed(t.strides))
    return _SdevTensor(nsh, nst, t.offset, t.buf, _tn_check_contig(nsh, nst))

def tensor_slice_axis(t_raw, axis_raw, start_raw, stop_raw):
    t = _tn_ensure(t_raw, 'tensor_slice_axis')
    nd = len(t.shape)
    ax = _tn_int(axis_raw, 'axis')
    if ax < 0:
        ax += nd
    if ax < 0 or ax >= nd:
        raise ValueError('tensor_slice_axis: axis out of range')
    dim = t.shape[ax]
    s0, s1 = _tn_int(start_raw, 'start'), _tn_int(stop_raw, 'stop')
    if s0 < 0:
        s0 += dim
    if s1 < 0:
        s1 += dim
    if s0 < 0 or s1 > dim or s0 >= s1:
        raise ValueError('tensor_slice_axis: invalid slice bounds')
    nsh = list(t.shape)
    nst = list(t.strides)
    nsh[ax] = s1 - s0
    noff = t.offset + s0 * t.strides[ax]
    return _SdevTensor(nsh, nst, noff, t.buf, _tn_check_contig(nsh, nst))

def tensor_contiguous(t_raw):
    t = _tn_ensure(t_raw, 'tensor_contiguous')
    tot = _tn_shape_size(t.shape)
    if t.is_contig and t.offset == 0 and len(t.buf) == tot:
        return t
    if t.is_contig:
        return _SdevTensor(list(t.shape), _tn_row_strides(t.shape), 0, list(t.buf[t.offset:t.offset + tot]), True)
    out = [t.buf[_tn_phys_at(t.shape, t.strides, t.offset, lin)] for lin in range(tot)]
    return _SdevTensor(list(t.shape), _tn_row_strides(t.shape), 0, out, True)

def tensor_reshape(t_raw, new_shape):
    t = _tn_ensure(t_raw, 'tensor_reshape')
    tot = _tn_shape_size(t.shape)
    if not isinstance(new_shape, list) or len(new_shape) < 1:
        raise ValueError('tensor_reshape: shape cannot be empty')
    sh = []
    neg_at = -1
    known = 1
    for i, x in enumerate(new_shape):
        d = _tn_int(x, 'dimension')
        if d == -1:
            if neg_at >= 0:
                raise ValueError('tensor_reshape: at most one dimension can be -1')
            neg_at = i
            sh.append(1)
        else:
            if d < 1:
                raise ValueError('tensor_reshape: invalid dimension')
            sh.append(d)
            known *= d
    if neg_at >= 0:
        if tot % known != 0:
            raise ValueError('tensor_reshape: cannot infer dimension for size')
        sh[neg_at] = tot // known
        known = tot
    if known != tot:
        raise ValueError('tensor_reshape: total size mismatch')
    if t.is_contig:
        return _SdevTensor(sh, _tn_row_strides(sh), t.offset, t.buf, True)
    c = tensor_contiguous(t)
    return _SdevTensor(sh, _tn_row_strides(sh), 0, c.buf, True)

def _tn_build_list(sh, st, src, depth, base_off):
    d = sh[depth]; s = st[depth]
    if depth == len(sh) - 1:
        return [src[base_off + i * s] for i in range(d)]
    return [_tn_build_list(sh, st, src, depth + 1, base_off + i * s) for i in range(d)]

def tensor_to_list(t_raw):
    t = _tn_ensure(t_raw, 'tensor_to_list')
    return _tn_build_list(t.shape, t.strides, t.buf, 0, t.offset)

def _tn_fmt_scalar(v):
    if math.isnan(v):
        return 'NaN'
    if math.isinf(v):
        return 'Infinity' if v > 0 else '-Infinity'
    if v == 0.0:
        return '0'
    if v == int(v) and abs(v) < 1e21:
        return str(int(v))
    return repr(float(v))

def _tn_fmt_rec(sh, st, src, depth, base_off):
    d = sh[depth]; s = st[depth]
    if depth == len(sh) - 1:
        return '[' + ', '.join(_tn_fmt_scalar(src[base_off + i * s]) for i in range(d)) + ']'
    return '[' + ', '.join(_tn_fmt_rec(sh, st, src, depth + 1, base_off + i * s) for i in range(d)) + ']'

def tensor_format(t_raw):
    t = _tn_ensure(t_raw, 'tensor_format')
    return _tn_fmt_rec(t.shape, t.strides, t.buf, 0, t.offset)

def _tn_binop(op, a_raw, b_raw):
    a = _tn_ensure(a_raw); b = _tn_ensure(b_raw)
    if a.shape == b.shape and a.is_contig and b.is_contig:
        tot = _tn_shape_size(a.shape)
        ba, bb, oa, ob = a.buf, b.buf, a.offset, b.offset
        if op == 1: out = [ba[oa + i] + bb[ob + i] for i in range(tot)]
        elif op == 2: out = [ba[oa + i] - bb[ob + i] for i in range(tot)]
        elif op == 3: out = [ba[oa + i] * bb[ob + i] for i in range(tot)]
        else: out = [ba[oa + i] / bb[ob + i] for i in range(tot)]
        return _SdevTensor(list(a.shape), _tn_row_strides(a.shape), 0, out, True)
    na, nb = len(a.shape), len(b.shape)
    nd = max(na, nb)
    osh = []; bsta = []; bstb = []
    for i in range(nd):
        da = a.shape[i - (nd - na)] if i >= nd - na else 1
        sta = a.strides[i - (nd - na)] if i >= nd - na else 0
        db = b.shape[i - (nd - nb)] if i >= nd - nb else 1
        stb = b.strides[i - (nd - nb)] if i >= nd - nb else 0
        if da != db and da != 1 and db != 1:
            raise ValueError('tensor shapes cannot broadcast')
        osh.append(max(da, db))
        bsta.append(0 if da == 1 else sta)
        bstb.append(0 if db == 1 else stb)
    tot = _tn_shape_size(osh)
    out = [0.0] * tot
    for lin in range(tot):
        va = a.buf[_tn_phys_at(osh, bsta, a.offset, lin)]
        vb = b.buf[_tn_phys_at(osh, bstb, b.offset, lin)]
        out[lin] = va + vb if op == 1 else va - vb if op == 2 else va * vb if op == 3 else va / vb
    return _SdevTensor(osh, _tn_row_strides(osh), 0, out, True)

def tensor_add(a, b): return _tn_binop(1, a, b)
def tensor_sub(a, b): return _tn_binop(2, a, b)
def tensor_mul(a, b): return _tn_binop(3, a, b)
def tensor_div(a, b): return _tn_binop(4, a, b)

def tensor_add_scalar(t_raw, k_raw):
    c = tensor_contiguous(t_raw); k = _tn_f64(k_raw)
    tot = _tn_shape_size(c.shape)
    return _SdevTensor(list(c.shape), _tn_row_strides(c.shape), 0, [c.buf[c.offset + i] + k for i in range(tot)], True)

def tensor_scale(t_raw, k_raw):
    c = tensor_contiguous(t_raw); k = _tn_f64(k_raw)
    tot = _tn_shape_size(c.shape)
    return _SdevTensor(list(c.shape), _tn_row_strides(c.shape), 0, [c.buf[c.offset + i] * k for i in range(tot)], True)

def tensor_relu(t_raw):
    c = tensor_contiguous(t_raw)
    tot = _tn_shape_size(c.shape)
    return _SdevTensor(list(c.shape), _tn_row_strides(c.shape), 0, [c.buf[c.offset + i] if c.buf[c.offset + i] > 0.0 else 0.0 for i in range(tot)], True)

def tensor_sum(t_raw):
    c = tensor_contiguous(t_raw)
    return _tn_sum8(c.buf, c.offset, _tn_shape_size(c.shape))

def tensor_mean(t_raw):
    c = tensor_contiguous(t_raw)
    tot = _tn_shape_size(c.shape)
    return _tn_sum8(c.buf, c.offset, tot) / float(tot)

def tensor_min(t_raw):
    c = tensor_contiguous(t_raw)
    tot = _tn_shape_size(c.shape)
    return min(c.buf[c.offset:c.offset + tot])

def tensor_max(t_raw):
    c = tensor_contiguous(t_raw)
    tot = _tn_shape_size(c.shape)
    return max(c.buf[c.offset:c.offset + tot])

def tensor_dot(a_raw, b_raw):
    a = _tn_ensure(a_raw, 'tensor_dot'); b = _tn_ensure(b_raw, 'tensor_dot')
    if len(a.shape) != 1 or len(b.shape) != 1:
        raise ValueError('tensor_dot requires 1D tensors')
    if a.shape[0] != b.shape[0]:
        raise ValueError('tensor_dot: length mismatch')
    ca, cb = tensor_contiguous(a), tensor_contiguous(b)
    return _tn_dot8(ca.buf, ca.offset, cb.buf, cb.offset, a.shape[0])

def _tn_matmul_2d(ca, off_a, cbt, off_bt, m, k, n, dst, dst_off):
    for r in range(m):
        row_a = off_a + r * k
        for c in range(n):
            dst[dst_off + r * n + c] = _tn_dot8(ca, row_a, cbt, off_bt + c * k, k)

def tensor_matmul(a_raw, b_raw):
    a = _tn_ensure(a_raw, 'tensor_matmul'); b = _tn_ensure(b_raw, 'tensor_matmul')
    na, nb = len(a.shape), len(b.shape)
    if na == 1 and nb == 1:
        raise ValueError('tensor_matmul requires at least one 2D+ tensor; use tensor_dot for 1D')
    if na == 1 and nb == 2:
        k = a.shape[0]
        if k != b.shape[0]:
            raise ValueError('tensor_matmul: inner dimension mismatch')
        return tensor_reshape(tensor_matmul(tensor_reshape(a, [1, k]), b), [b.shape[1]])
    if na == 2 and nb == 1:
        m, k = a.shape[0], a.shape[1]
        if k != b.shape[0]:
            raise ValueError('tensor_matmul: inner dimension mismatch')
        return tensor_reshape(tensor_matmul(a, tensor_reshape(b, [k, 1])), [m])
    if na == 2 and nb == 2:
        m, k = a.shape[0], a.shape[1]
        if k != b.shape[0]:
            raise ValueError('tensor_matmul: inner dimension mismatch')
        n = b.shape[1]
        ca = tensor_contiguous(a)
        cbt = tensor_contiguous(tensor_transpose(b))
        out = [0.0] * (m * n)
        _tn_matmul_2d(ca.buf, ca.offset, cbt.buf, cbt.offset, m, k, n, out, 0)
        return _SdevTensor([m, n], [n, 1], 0, out, True)
    sq_a = sq_b = False
    wa, wb = a, b
    if na == 1:
        sq_a = True; wa = tensor_reshape(a, [1, a.shape[0]]); na = 2
    if nb == 1:
        sq_b = True; wb = tensor_reshape(b, [b.shape[0], 1]); nb = 2
    m, k = wa.shape[na - 2], wa.shape[na - 1]
    if k != wb.shape[nb - 2]:
        raise ValueError('tensor_matmul: inner dimension mismatch')
    n = wb.shape[nb - 1]
    ba, bb = na - 2, nb - 2
    bnd = max(ba, bb)
    ca_all, cb_all = tensor_contiguous(wa), tensor_contiguous(wb)
    bshape = []; bsta = []; bstb = []; batches = 1
    for i in range(bnd):
        da = wa.shape[i - (bnd - ba)] if i >= bnd - ba else 1
        sta = ca_all.strides[i - (bnd - ba)] if i >= bnd - ba else 0
        db = wb.shape[i - (bnd - bb)] if i >= bnd - bb else 1
        stb = cb_all.strides[i - (bnd - bb)] if i >= bnd - bb else 0
        if da != db and da != 1 and db != 1:
            raise ValueError('tensor_matmul: batch dimensions cannot broadcast')
        dmax = max(da, db)
        bshape.append(dmax); batches *= dmax
        bsta.append(0 if da == 1 else sta)
        bstb.append(0 if db == 1 else stb)
    out = [0.0] * (batches * m * n)
    bt_buf = [0.0] * (n * k)
    for b_idx in range(batches):
        off_a = _tn_phys_at(bshape, bsta, ca_all.offset, b_idx)
        off_b = _tn_phys_at(bshape, bstb, cb_all.offset, b_idx)
        for r0 in range(k):
            for c0 in range(n):
                bt_buf[c0 * k + r0] = cb_all.buf[off_b + r0 * n + c0]
        _tn_matmul_2d(ca_all.buf, off_a, bt_buf, 0, m, k, n, out, b_idx * m * n)
    osh = (bshape + [n]) if sq_a else (bshape + [m]) if sq_b else (bshape + [m, n])
    return _SdevTensor(osh, _tn_row_strides(osh), 0, out, True)

_TENSOR_TABLE = [
    ('tensor_add', tensor_add, 2), ('tensor_add_scalar', tensor_add_scalar, 2),
    ('tensor_arange', tensor_arange, 3), ('tensor_contiguous', tensor_contiguous, 1),
    ('tensor_create', tensor_create, 2), ('tensor_div', tensor_div, 2),
    ('tensor_dot', tensor_dot, 2), ('tensor_eye', tensor_eye, 1),
    ('tensor_format', tensor_format, 1), ('tensor_from_nested', tensor_from_nested, 2),
    ('tensor_full', tensor_full, 2), ('tensor_get', tensor_get, 2),
    ('tensor_is_contiguous', tensor_is_contiguous, 1), ('tensor_matmul', tensor_matmul, 2),
    ('tensor_max', tensor_max, 1), ('tensor_mean', tensor_mean, 1),
    ('tensor_min', tensor_min, 1), ('tensor_mul', tensor_mul, 2),
    ('tensor_ndim', tensor_ndim, 1), ('tensor_ones', tensor_ones, 1),
    ('tensor_relu', tensor_relu, 1), ('tensor_reshape', tensor_reshape, 2),
    ('tensor_scale', tensor_scale, 2), ('tensor_set', tensor_set, 3),
    ('tensor_shape', tensor_shape, 1), ('tensor_size', tensor_size, 1),
    ('tensor_slice_axis', tensor_slice_axis, 4), ('tensor_strides', tensor_strides, 1),
    ('tensor_sub', tensor_sub, 2), ('tensor_sum', tensor_sum, 1),
    ('tensor_to_list', tensor_to_list, 1), ('tensor_transpose', tensor_transpose, 1),
    ('tensor_zeros', tensor_zeros, 1),
]

def _register_tensor(builtins):
    def wrap(name, impl):
        def call(args, line):
            try:
                return impl(*args)
            except SdevError:
                raise
            except Exception as e:
                raise SdevError(f'{name}(): {e}', line)
        return call
    for name, impl, arity in _TENSOR_TABLE:
        builtins[name] = SdevBuiltin(name, wrap(name, impl), arity, arity)

# ============= Reverse-Mode Autograd & Optimizers =============
# Line-for-line port of lang/stdlib/v2/autograd.sdev and src/lang/builtins/autograd.ts.

class _SdevAgNode:
    __slots__ = ('val', 'grad', 'requires_grad', 'id')
    def __init__(self, val, grad, requires_grad, node_id):
        self.val = val
        self.grad = grad
        self.requires_grad = requires_grad
        self.id = node_id
    def __repr__(self):
        return f'Var({tensor_format(self.val)})'

class _SdevAdamOpt:
    __slots__ = ('step', 'm', 'v')
    def __init__(self, m, v):
        self.step = 0
        self.m = m
        self.v = v

_AG_TAPE = []
_AG_NEXT_ID = [0]

def _ag_ensure(v, fn_name='ag'):
    if isinstance(v, _SdevAgNode):
        return v
    raise ValueError(f'{fn_name}: expected an autograd node (ag_param or ag_const)')

def _ag_make(val_raw, req, clone_val=False):
    c = tensor_contiguous(val_raw)
    if clone_val:
        val = _SdevTensor(list(c.shape), list(c.strides), 0, list(c.buf[c.offset:c.offset + tensor_size(c)]), True)
    else:
        val = c
    nid = _AG_NEXT_ID[0]
    _AG_NEXT_ID[0] = nid + 1
    return _SdevAgNode(val, tensor_zeros(val.shape), bool(req), nid)

def _ag_acc_grad(node, delta_raw):
    if not node.requires_grad:
        return
    g = node.grad
    dc = tensor_contiguous(delta_raw)
    if g.shape == dc.shape:
        for i in range(len(g.buf)):
            g.buf[g.offset + i] += dc.buf[dc.offset + i]
        return
    nd_d = len(dc.shape)
    nd_t = len(g.shape)
    pad = nd_d - nd_t
    tot_d = tensor_size(dc)
    for lin in range(tot_d):
        rem = lin
        t_idx = g.offset
        for ax in range(nd_d - 1, -1, -1):
            dd = dc.shape[ax]
            coord = rem % dd
            rem = rem // dd
            tax = ax - pad
            if tax >= 0 and g.shape[tax] > 1:
                t_idx += coord * g.strides[tax]
        g.buf[t_idx] += dc.buf[dc.offset + lin]

def ag_reset():
    _AG_TAPE.clear()
    return 0

def ag_param(t): return _ag_make(tensor_contiguous(t), True, True)
def ag_const(t): return _ag_make(tensor_contiguous(t), False, False)
def ag_value(n): return _ag_ensure(n, 'ag_value').val
def ag_grad(n): return _ag_ensure(n, 'ag_grad').grad

def ag_zero_grad(params):
    if not isinstance(params, list):
        raise ValueError('ag_zero_grad: expected list of parameters')
    for p_raw in params:
        p = _ag_ensure(p_raw, 'ag_zero_grad')
        for i in range(len(p.grad.buf)):
            p.grad.buf[i] = 0.0
    return len(params)

def ag_add(a_raw, b_raw):
    a, b = _ag_ensure(a_raw, 'ag_add'), _ag_ensure(b_raw, 'ag_add')
    req = a.requires_grad or b.requires_grad
    out = _ag_make(tensor_add(a.val, b.val), req)
    if req: _AG_TAPE.append((1, out, a, b, 0.0, None))
    return out

def ag_sub(a_raw, b_raw):
    a, b = _ag_ensure(a_raw, 'ag_sub'), _ag_ensure(b_raw, 'ag_sub')
    req = a.requires_grad or b.requires_grad
    out = _ag_make(tensor_sub(a.val, b.val), req)
    if req: _AG_TAPE.append((2, out, a, b, 0.0, None))
    return out

def ag_mul(a_raw, b_raw):
    a, b = _ag_ensure(a_raw, 'ag_mul'), _ag_ensure(b_raw, 'ag_mul')
    req = a.requires_grad or b.requires_grad
    out = _ag_make(tensor_mul(a.val, b.val), req)
    if req: _AG_TAPE.append((3, out, a, b, 0.0, None))
    return out

def ag_scale(a_raw, k_raw):
    a = _ag_ensure(a_raw, 'ag_scale'); k = _tn_f64(k_raw)
    out = _ag_make(tensor_scale(a.val, k), a.requires_grad)
    if a.requires_grad: _AG_TAPE.append((4, out, a, None, k, None))
    return out

def ag_matmul(a_raw, b_raw):
    a, b = _ag_ensure(a_raw, 'ag_matmul'), _ag_ensure(b_raw, 'ag_matmul')
    if tensor_ndim(a.val) != 2 or tensor_ndim(b.val) != 2:
        raise ValueError('ag_matmul requires 2D tensors')
    req = a.requires_grad or b.requires_grad
    out = _ag_make(tensor_matmul(a.val, b.val), req)
    if req: _AG_TAPE.append((5, out, a, b, 0.0, None))
    return out

def ag_relu(a_raw):
    a = _ag_ensure(a_raw, 'ag_relu')
    out = _ag_make(tensor_relu(a.val), a.requires_grad)
    if a.requires_grad: _AG_TAPE.append((6, out, a, None, 0.0, None))
    return out

def ag_sigmoid(a_raw):
    a = _ag_ensure(a_raw, 'ag_sigmoid')
    c = tensor_contiguous(a.val)
    n = tensor_size(c)
    buf = [1.0 / (1.0 + math.exp(-c.buf[c.offset + i])) for i in range(n)]
    out = _ag_make(_SdevTensor(list(c.shape), list(c.strides), 0, buf, True), a.requires_grad)
    if a.requires_grad: _AG_TAPE.append((7, out, a, None, 0.0, None))
    return out

def ag_tanh(a_raw):
    a = _ag_ensure(a_raw, 'ag_tanh')
    c = tensor_contiguous(a.val)
    n = tensor_size(c)
    buf = [0.0] * n
    for i in range(n):
        x = c.buf[c.offset + i]
        if x >= 0.0:
            e = math.exp(-2.0 * x)
            buf[i] = (1.0 - e) / (1.0 + e)
        else:
            e = math.exp(2.0 * x)
            buf[i] = (e - 1.0) / (e + 1.0)
    out = _ag_make(_SdevTensor(list(c.shape), list(c.strides), 0, buf, True), a.requires_grad)
    if a.requires_grad: _AG_TAPE.append((8, out, a, None, 0.0, None))
    return out

def ag_sum(a_raw):
    a = _ag_ensure(a_raw, 'ag_sum')
    out = _ag_make(_SdevTensor([1], [1], 0, [tensor_sum(a.val)], True), a.requires_grad)
    if a.requires_grad: _AG_TAPE.append((9, out, a, None, 0.0, None))
    return out

def ag_mean(a_raw):
    a = _ag_ensure(a_raw, 'ag_mean')
    out = _ag_make(_SdevTensor([1], [1], 0, [tensor_mean(a.val)], True), a.requires_grad)
    if a.requires_grad: _AG_TAPE.append((10, out, a, None, 0.0, None))
    return out

def ag_mse(pred_raw, target_raw):
    pred, target = _ag_ensure(pred_raw, 'ag_mse'), _ag_ensure(target_raw, 'ag_mse')
    diff = tensor_sub(pred.val, target.val)
    loss_val = tensor_mean(tensor_mul(diff, diff))
    req = pred.requires_grad or target.requires_grad
    out = _ag_make(_SdevTensor([1], [1], 0, [loss_val], True), req)
    if req: _AG_TAPE.append((11, out, pred, target, 0.0, diff))
    return out

def ag_softmax_ce(logits_raw, targets_raw):
    logits = _ag_ensure(logits_raw, 'ag_softmax_ce')
    lt = tensor_contiguous(logits.val)
    if len(lt.shape) != 2:
        raise ValueError('ag_softmax_ce requires 2D [rows, vocab] logits')
    rows, vocab = lt.shape[0], lt.shape[1]
    if not isinstance(targets_raw, list) or len(targets_raw) != rows:
        raise ValueError('ag_softmax_ce: target_ids length mismatch')
    tgts = [_tn_int(x, 'class id') for x in targets_raw]
    probs = [0.0] * (rows * vocab)
    total_nll = 0.0
    for r in range(rows):
        base = r * vocab
        mx = lt.buf[lt.offset + base]
        for c in range(1, vocab):
            v = lt.buf[lt.offset + base + c]
            if v > mx: mx = v
        s = 0.0
        for c in range(vocab):
            e = math.exp(lt.buf[lt.offset + base + c] - mx)
            probs[base + c] = e
            s += e
        for c in range(vocab):
            probs[base + c] /= s
        tgt = tgts[r]
        if tgt < 0 or tgt >= vocab:
            raise ValueError('ag_softmax_ce: target class out of range')
        total_nll -= math.log(probs[base + tgt] + 1e-12)
    out = _ag_make(_SdevTensor([1], [1], 0, [total_nll / float(rows)], True), logits.requires_grad)
    if logits.requires_grad: _AG_TAPE.append((12, out, logits, None, 0.0, (probs, tgts, rows, vocab)))
    return out

def ag_backward(loss_raw):
    loss = _ag_ensure(loss_raw, 'ag_backward')
    for i in range(len(loss.grad.buf)):
        loss.grad.buf[i] = 1.0
    for k in range(len(_AG_TAPE) - 1, -1, -1):
        op, out_n, a_n, b_n, fk, aux = _AG_TAPE[k]
        d_out = out_n.grad
        if op == 1:
            _ag_acc_grad(a_n, d_out); _ag_acc_grad(b_n, d_out)
        elif op == 2:
            _ag_acc_grad(a_n, d_out)
            if b_n.requires_grad: _ag_acc_grad(b_n, tensor_scale(d_out, -1.0))
        elif op == 3:
            if a_n.requires_grad: _ag_acc_grad(a_n, tensor_mul(d_out, b_n.val))
            if b_n.requires_grad: _ag_acc_grad(b_n, tensor_mul(d_out, a_n.val))
        elif op == 4:
            _ag_acc_grad(a_n, tensor_scale(d_out, fk))
        elif op == 5:
            if a_n.requires_grad: _ag_acc_grad(a_n, tensor_matmul(d_out, tensor_transpose(b_n.val)))
            if b_n.requires_grad: _ag_acc_grad(b_n, tensor_matmul(tensor_transpose(a_n.val), d_out))
        elif op == 6:
            av = a_n.val; n = tensor_size(av)
            buf = [d_out.buf[d_out.offset + i] if av.buf[av.offset + i] > 0.0 else 0.0 for i in range(n)]
            _ag_acc_grad(a_n, _SdevTensor(list(av.shape), list(av.strides), 0, buf, True))
        elif op == 7:
            sv = out_n.val; n = tensor_size(sv)
            buf = [d_out.buf[i] * sv.buf[i] * (1.0 - sv.buf[i]) for i in range(n)]
            _ag_acc_grad(a_n, _SdevTensor(list(sv.shape), list(sv.strides), 0, buf, True))
        elif op == 8:
            tv = out_n.val; n = tensor_size(tv)
            buf = [d_out.buf[i] * (1.0 - tv.buf[i] * tv.buf[i]) for i in range(n)]
            _ag_acc_grad(a_n, _SdevTensor(list(tv.shape), list(tv.strides), 0, buf, True))
        elif op == 9:
            _ag_acc_grad(a_n, tensor_full(tensor_shape(a_n.val), d_out.buf[0]))
        elif op == 10:
            _ag_acc_grad(a_n, tensor_full(tensor_shape(a_n.val), d_out.buf[0] / float(tensor_size(a_n.val))))
        elif op == 11:
            diff = aux
            sc = (2.0 / float(tensor_size(diff))) * d_out.buf[0]
            if a_n.requires_grad: _ag_acc_grad(a_n, tensor_scale(diff, sc))
            if b_n.requires_grad: _ag_acc_grad(b_n, tensor_scale(diff, -sc))
        elif op == 12:
            probs, tgts, rows, vocab = aux
            sc = d_out.buf[0] / float(rows)
            buf = [0.0] * (rows * vocab)
            for r in range(rows):
                base = r * vocab; tgt = tgts[r]
                for c in range(vocab):
                    p = probs[base + c] - (1.0 if c == tgt else 0.0)
                    buf[base + c] = sc * p
            _ag_acc_grad(a_n, _SdevTensor([rows, vocab], [vocab, 1], 0, buf, True))
    return tensor_sum(loss.val)

def ag_sgd_step(params, lr_raw):
    if not isinstance(params, list):
        raise ValueError('ag_sgd_step: expected list of parameters')
    lr = _tn_f64(lr_raw)
    for p_raw in params:
        p = _ag_ensure(p_raw, 'ag_sgd_step')
        for i in range(len(p.val.buf)):
            p.val.buf[i] -= lr * p.grad.buf[i]
            p.grad.buf[i] = 0.0
    return len(params)

def ag_adam_init(params):
    if not isinstance(params, list):
        raise ValueError('ag_adam_init: expected list of parameters')
    ms = [tensor_zeros(_ag_ensure(p, 'ag_adam_init').val.shape) for p in params]
    vs = [tensor_zeros(_ag_ensure(p, 'ag_adam_init').val.shape) for p in params]
    return _SdevAdamOpt(ms, vs)

def ag_adam_step(opt, params, lr_raw):
    if not isinstance(opt, _SdevAdamOpt):
        raise ValueError('ag_adam_step: expected optimizer state from ag_adam_init')
    if not isinstance(params, list):
        raise ValueError('ag_adam_step: expected list of parameters')
    lr = _tn_f64(lr_raw)
    opt.step += 1
    t = opt.step
    bc1 = 1.0 - math.pow(0.9, t)
    bc2 = 1.0 - math.pow(0.999, t)
    for i, p_raw in enumerate(params):
        p = _ag_ensure(p_raw, 'ag_adam_step')
        vbuf, gbuf, mbuf, v2buf = p.val.buf, p.grad.buf, opt.m[i].buf, opt.v[i].buf
        for j in range(len(vbuf)):
            g = gbuf[j]
            m_new = 0.9 * mbuf[j] + 0.1 * g
            v_new = 0.999 * v2buf[j] + 0.001 * g * g
            mbuf[j] = m_new; v2buf[j] = v_new
            m_hat = m_new / bc1; v_hat = v_new / bc2
            vbuf[j] -= lr * m_hat / (math.sqrt(v_hat) + 1e-8)
            gbuf[j] = 0.0
    return t

_AUTOGRAD_TABLE = [
    ('ag_adam_init', ag_adam_init, 1), ('ag_adam_step', ag_adam_step, 3),
    ('ag_add', ag_add, 2), ('ag_backward', ag_backward, 1),
    ('ag_const', ag_const, 1), ('ag_grad', ag_grad, 1),
    ('ag_matmul', ag_matmul, 2), ('ag_mean', ag_mean, 1),
    ('ag_mse', ag_mse, 2), ('ag_mul', ag_mul, 2),
    ('ag_param', ag_param, 1), ('ag_relu', ag_relu, 1),
    ('ag_reset', ag_reset, 0), ('ag_scale', ag_scale, 2),
    ('ag_sgd_step', ag_sgd_step, 2), ('ag_sigmoid', ag_sigmoid, 1),
    ('ag_softmax_ce', ag_softmax_ce, 2), ('ag_sub', ag_sub, 2),
    ('ag_sum', ag_sum, 1), ('ag_tanh', ag_tanh, 1),
    ('ag_value', ag_value, 1), ('ag_zero_grad', ag_zero_grad, 1),
]

def _register_autograd(builtins):
    def wrap(name, impl):
        def call(args, line):
            try:
                return impl(*args)
            except SdevError:
                raise
            except Exception as e:
                raise SdevError(f'{name}(): {e}', line)
        return call
    for name, impl, arity in _AUTOGRAD_TABLE:
        builtins[name] = SdevBuiltin(name, wrap(name, impl), arity, arity)
# ============================================================
# Low-level SDEV over simulated memory: peek/poke, bit_*, interrupts and the
# timer, tasks, atomics and locks, arenas/pools/bytes, C stand-ins and the
# float intrinsics. Line-for-line port of lang/stdlib/v2/{hw,irq,tasks,
# atomic,alloc,ffi}.sdev, identical to src/lang/builtins/lowlevel.ts — keep
# the three in step (scripts/test-lowlevel-parity.ts). Each interpreter gets
# its own memory, interrupt controller and task table.
# ============================================================
LOWLEVEL_BUILTIN_NAMES = [
    'peek8', 'peek16', 'peek32', 'peek64', 'poke8', 'poke16', 'poke32', 'poke64', 'barrier', 'asm', 'ram_take',
    'bit_and', 'bit_or', 'bit_xor', 'bit_not', 'bit_shl', 'bit_shr', 'sysreg_read', 'sysreg_write', 'link_addr',
    'interrupts_on', 'interrupts_off', 'irq_enable', 'irq_disable', 'irq_trigger', 'timer_irq', 'timer_freq',
    'timer_now', 'timer_start', 'timer_stop', 'wait_for_interrupt',
    'task_spawn', 'task_yield', 'task_join', 'task_done', 'task_id', 'tasks_preempt',
    'atomic_load', 'atomic_store', 'atomic_add', 'atomic_swap', 'atomic_cas', 'lock_try', 'lock_acquire', 'lock_release',
    'arena_at', 'arena_new', 'arena_alloc_aligned', 'arena_alloc', 'arena_mark', 'arena_rewind', 'arena_reset',
    'arena_used', 'arena_left', 'pool_new', 'pool_at', 'pool_alloc', 'pool_owns', 'pool_free', 'pool_used',
    'pool_left', 'pool_block_size', 'bytes_copy', 'bytes_fill', 'bytes_equal',
    'c_mock', 'c_fn', 'c_call', 'c_export', 'c_string', 'c_text',
    '__shape_i8', '__shape_i16', '__shape_i32', '__shape_i64',
    'i2f', 'f2i', 'fneg', 'fabs', 'fsqrt', 'fsin', 'fcos', 'ftan', 'fexp', 'flog', 'fpow', 'fceil', 'ffloor', 'fround',
]

def _register_lowlevel(builtins, interp):
    WORD_BITS = 64
    def num(v):
        if isinstance(v, bool):
            return 1 if v else 0
        try:
            x = float(v) if not isinstance(v, int) else v
        except (TypeError, ValueError):
            return 0
        if isinstance(x, float):
            if x != x or x in (float('inf'), float('-inf')):
                return 0
            return int(x)
        return x
    def flt(v):
        try:
            return float(v)
        except (TypeError, ValueError):
            return 0.0
    def callable_(v):
        return isinstance(v, (SdevBuiltin, SdevUserFunc, SdevLambda, SdevBoundMethod))
    def text(v):
        return interp._stringify(v)

    # ---------------- hw.sdev ----------------
    memory = {}
    st = {'ram': 0x1000_0000, 'ffi': 0x6000_0000}
    sysregs = {}
    links = {}
    def byte_at(addr):
        return memory.get(addr, 0)
    def read_unsigned(addr, count):
        v = 0
        for i in range(count - 1, -1, -1):
            v = v * 256 + byte_at(addr + i)
        return v
    def write(addr, v, count):
        rest = v
        for i in range(count):
            memory[addr + i] = rest % 256
            rest = rest // 256
        return 0
    def ram_take(n):
        at = st['ram']
        st['ram'] = at + ((n + 7) // 8) * 8
        return at
    def bit_shl(a, n):
        return a if n <= 0 else a << n
    def bit_shr(a, n):
        if n <= 0:
            return a
        v = a >> n
        if a >= 0:
            return v
        return v & ((1 << max(0, WORD_BITS - n)) - 1)
    def link_addr(name):
        if name not in links:
            links[name] = ram_take(8)
        return links[name]

    # ---------------- irq.sdev ----------------
    irq = {}
    def irq_get(k):
        return irq.get(k, 0)
    def irq_put(k, v):
        irq[k] = v
        return 0
    def timer_due():
        if irq_get('armed') == 0:
            return False
        if irq_get('en:30') == 0:
            return False
        return irq_get('deadline') <= irq_get('now')
    def run_handler(i, line):
        handler = interp.global_env.get('on_interrupt', line) if interp.global_env.has('on_interrupt') else None
        if not callable_(handler):
            raise SdevError('an interrupt arrived but there is no on_interrupt(id) function to handle it', line)
        irq_put('on', 0)
        interp._call_function(handler, [i], line)
        irq_put('on', 1)
        return 0
    def deliver(line):
        going = True
        while going:
            going = False
            if irq_get('on') == 1:
                for i in range(16):
                    if irq_get('pend:' + str(i)) == 1:
                        irq_put('pend:' + str(i), 0)
                        run_handler(i, line)
                        going = True
                        break
                if not going and timer_due():
                    run_handler(30, line)
                    going = True
        return 0
    def interrupts_on(line):
        irq_put('on', 1)
        return deliver(line)
    def irq_enable(i, line):
        irq_put('en:' + str(i), 1)
        return deliver(line)
    def irq_trigger(i, line):
        irq_put('pend:' + str(int(math.fmod(i, 16))), 1)  # % keeps the dividend's sign, as in v2
        return deliver(line)
    def timer_start(ticks):
        irq_put('deadline', irq_get('now') + ticks)
        irq_put('armed', 1)
        return 0
    def wait_for_interrupt(line):
        deliver(line)
        if irq_get('armed') == 1 and irq_get('en:30') == 1:
            if irq_get('deadline') > irq_get('now'):
                irq_put('now', irq_get('deadline'))
            return deliver(line)
        raise SdevError('wait_for_interrupt(): nothing can interrupt (no timer running with irq_enable(timer_irq())), so the core would sleep forever', line)

    # ---------------- tasks.sdev ----------------
    tasks = {}
    def task_get(k):
        return tasks.get(k, 0)
    def task_run(i, line):
        tasks['state:' + str(i)] = 3
        caller = task_get('current')
        tasks['current'] = i
        result = interp._call_function(tasks['fn:' + str(i)], [tasks.get('arg:' + str(i))], line)
        tasks['current'] = caller
        tasks['result:' + str(i)] = result
        tasks['state:' + str(i)] = 2
        return 0
    def task_spawn(fn, arg, line):
        if not callable_(fn):
            raise SdevError('task_spawn() needs a function as its first argument', line)
        i = task_get('count') + 1
        if i > 7:
            return -1
        tasks['count'] = i
        tasks['fn:' + str(i)] = fn
        tasks['arg:' + str(i)] = arg
        tasks['state:' + str(i)] = 1
        return i
    def task_yield(line):
        i = 1
        while i <= task_get('count'):
            if task_get('state:' + str(i)) == 1:
                task_run(i, line)
            i += 1
        return 0
    def task_join(i, line):
        if i < 1 or i > task_get('count'):
            return -1
        if task_get('state:' + str(i)) == 1:
            task_run(i, line)
        if task_get('state:' + str(i)) == 3:
            raise SdevError(f'task_join({i}): the task is waiting for itself or for a task that waits for it', line)
        return tasks.get('result:' + str(i), 0)

    # ---------------- atomic.sdev ----------------
    def atomic_add(addr, n):
        write(addr, read_unsigned(addr, 4) + n, 4)
        return read_unsigned(addr, 4)
    def atomic_swap(addr, v):
        old = read_unsigned(addr, 4)
        write(addr, v, 4)
        return old
    def atomic_cas(addr, expected, new):
        if read_unsigned(addr, 4) == expected:
            write(addr, new, 4)
            return 1
        return 0
    def lock_try(addr):
        if read_unsigned(addr, 4) == 0:
            write(addr, 1, 4)
            return 1
        return 0
    def lock_acquire(addr, line):
        if lock_try(addr) == 0:
            raise SdevError(f'lock_acquire({addr}): the lock is already held and nothing else can run to release it', line)
        return 0

    # ---------------- alloc.sdev ----------------
    ARENA_HEAD = 24
    POOL_HEAD = 48
    def p64(a):
        return read_unsigned(a, 8)
    def w64(a, v):
        return write(a, v, 8)
    def tdiv(a, b):
        q = abs(a) // abs(b)
        return q if (a >= 0) == (b > 0) else -q
    def round_up(n, align):
        return tdiv(n + align - 1, align) * align
    def zero(addr, n):
        i = 0
        while i < n:
            w64(addr + i, 0)
            i += 8
        return 0
    def arena_at(addr, size):
        start = round_up(addr + ARENA_HEAD, 8)
        if size < start - addr:
            return 0
        w64(addr, start); w64(addr + 8, addr + size); w64(addr + 16, start)
        return addr
    def arena_new(size):
        n = round_up(size, 8) + ARENA_HEAD
        return arena_at(ram_take(n), n)
    def arena_alloc_aligned(a, n, align):
        at = round_up(p64(a + 16), align)
        end_at = round_up(at + n, 8)
        if n < 0 or end_at > p64(a + 8):
            return 0
        w64(a + 16, end_at)
        zero(at, end_at - at)
        return at
    def arena_rewind(a, mark):
        if mark >= p64(a) and mark <= p64(a + 16):
            w64(a + 16, mark)
            return 1
        return 0
    def arena_reset(a):
        w64(a + 16, p64(a))
        return 0
    def block_size(size):
        return max(8, round_up(size, 8))
    def pool_bytes_for(size, count):
        return POOL_HEAD + round_up(count, 8) + count * block_size(size)
    def pool_layout(addr, block, count):
        w64(addr, block); w64(addr + 8, count)
        marks = addr + POOL_HEAD
        w64(addr + 16, marks)
        data = round_up(marks + count, 8)
        w64(addr + 24, data)
        w64(addr + 40, 0); w64(addr + 32, 0)
        for i in range(count - 1, -1, -1):
            b = data + i * block
            write(marks + i, 0, 1)
            w64(b, p64(addr + 32))
            w64(addr + 32, b)
        return addr
    def pool_new(size, count):
        return pool_layout(ram_take(pool_bytes_for(size, count)), block_size(size), count)
    def pool_at(addr, nbytes, size):
        block = block_size(size)
        count = tdiv(nbytes - POOL_HEAD - 8, block + 1)
        while count > 0 and pool_bytes_for(block, count) > nbytes:
            count -= 1
        if count <= 0:
            return 0
        return pool_layout(addr, block, count)
    def pool_alloc(p):
        b = p64(p + 32)
        if b == 0:
            return 0
        w64(p + 32, p64(b))
        write(p64(p + 16) + tdiv(b - p64(p + 24), p64(p)), 1, 1)
        w64(p + 40, p64(p + 40) + 1)
        zero(b, p64(p))
        return b
    def pool_owns(p, addr):
        block = p64(p)
        off = addr - p64(p + 24)
        if off < 0 or off >= p64(p + 8) * block or math.fmod(off, block) != 0:
            return 0
        return byte_at(p64(p + 16) + tdiv(off, block))
    def pool_free(p, addr):
        if pool_owns(p, addr) == 0:
            return 0
        write(p64(p + 16) + tdiv(addr - p64(p + 24), p64(p)), 0, 1)
        w64(addr, p64(p + 32))
        w64(p + 32, addr)
        w64(p + 40, p64(p + 40) - 1)
        return 1
    def bytes_copy(dst, src, n):
        if dst > src and dst < src + n:
            for i in range(n - 1, -1, -1):
                write(dst + i, byte_at(src + i), 1)
            return dst
        for i in range(n):
            write(dst + i, byte_at(src + i), 1)
        return dst
    def bytes_fill(dst, v, n):
        for i in range(n):
            write(dst + i, v, 1)
        return dst
    def bytes_equal(a, b, n):
        for i in range(n):
            if byte_at(a + i) != byte_at(b + i):
                return 0
        return 1

    # ---------------- ffi.sdev ----------------
    ffi = {}
    def c_fn(name, line):
        key = 'fn:' + name
        if key in ffi:
            return ffi[key]
        raise SdevError(f'c_fn: there is no C function {name} on this runtime; register an SDEV stand-in first with c_mock', line)
    def c_call(fn, args, line):
        if not callable_(fn):
            raise SdevError('c_call() needs a function from c_fn as its first argument', line)
        if not isinstance(args, list):
            raise SdevError('c_call() needs a list of arguments', line)
        if len(args) > 8:
            raise SdevError('c_call: C takes at most 8 arguments', line)
        return interp._call_function(fn, list(args), line)
    def c_string(s):
        n = len(s) + 1
        p = st['ffi']
        st['ffi'] = p + (n + 8) - (n + 8) % 8
        for i, ch in enumerate(s):
            write(p + i, ord(ch), 1)
        write(p + len(s), 0, 1)
        return p
    def c_text(p):
        out = []
        i = 0
        while byte_at(p + i) != 0:
            out.append(chr(byte_at(p + i)))
            i += 1
        return ''.join(out)

    # ---------------- floats ----------------
    def whole(x):
        # Whole floats stay floats only when they cannot be ints (inf/nan).
        if isinstance(x, float) and x.is_integer():
            return int(x)
        return x
    def f2i(x):
        if x != x:
            return 0
        if x in (float('inf'), float('-inf')):
            return 0
        return int(x)
    def fround(x):
        if x != x or x in (float('inf'), float('-inf')):
            return x
        return round(x)  # halves to the even neighbour, like f64.nearest
    def safe(fn):
        def go(*a):
            try:
                return fn(*a)
            except (ValueError, OverflowError, ZeroDivisionError):
                return float('nan')
        return go
    def flog(x):
        if x == 0:
            return float('-inf')
        if x < 0:
            return float('nan')
        return math.log(x)

    # name: (arity, argument kinds, implementation). Kinds: n integer,
    # f float, r raw value, line = pass the line number last.
    table = {
        'peek8': ('n', lambda a: read_unsigned(a, 1)), 'peek16': ('n', lambda a: read_unsigned(a, 2)),
        'peek32': ('n', lambda a: read_unsigned(a, 4)), 'peek64': ('n', lambda a: read_unsigned(a, 8)),
        'poke8': ('nn', lambda a, v: write(a, v, 1)), 'poke16': ('nn', lambda a, v: write(a, v, 2)),
        'poke32': ('nn', lambda a, v: write(a, v, 4)), 'poke64': ('nn', lambda a, v: write(a, v, 8)),
        'barrier': ('', lambda: 0), 'asm': ('r', lambda c: 0), 'ram_take': ('n', ram_take),
        'bit_and': ('nn', lambda a, b: a & b), 'bit_or': ('nn', lambda a, b: a | b),
        'bit_xor': ('nn', lambda a, b: a ^ b), 'bit_not': ('n', lambda a: -a - 1),
        'bit_shl': ('nn', bit_shl), 'bit_shr': ('nn', bit_shr),
        'sysreg_read': ('r', lambda nm: sysregs.get(text(nm), 0)),
        'sysreg_write': ('rn', lambda nm, v: (sysregs.__setitem__(text(nm), v), 0)[1]),
        'link_addr': ('r', lambda nm: link_addr(text(nm))),
        'interrupts_on': ('L', interrupts_on), 'interrupts_off': ('', lambda: irq_put('on', 0)),
        'irq_enable': ('nL', irq_enable), 'irq_disable': ('n', lambda i: irq_put('en:' + str(i), 0)),
        'irq_trigger': ('nL', irq_trigger), 'timer_irq': ('', lambda: 30), 'timer_freq': ('', lambda: 62500000),
        'timer_now': ('', lambda: irq_get('now')), 'timer_start': ('n', timer_start),
        'timer_stop': ('', lambda: irq_put('armed', 0)), 'wait_for_interrupt': ('L', wait_for_interrupt),
        'task_spawn': ('rrL', task_spawn), 'task_yield': ('L', task_yield), 'task_join': ('nL', task_join),
        'task_done': ('n', lambda i: 1 if task_get('state:' + str(i)) == 2 else 0),
        'task_id': ('', lambda: task_get('current')), 'tasks_preempt': ('n', lambda t: 0),
        'atomic_load': ('n', lambda a: read_unsigned(a, 4)), 'atomic_store': ('nn', lambda a, v: write(a, v, 4)),
        'atomic_add': ('nn', atomic_add), 'atomic_swap': ('nn', atomic_swap), 'atomic_cas': ('nnn', atomic_cas),
        'lock_try': ('n', lock_try), 'lock_acquire': ('nL', lock_acquire), 'lock_release': ('n', lambda a: write(a, 0, 4)),
        'arena_at': ('nn', arena_at), 'arena_new': ('n', arena_new), 'arena_alloc_aligned': ('nnn', arena_alloc_aligned),
        'arena_alloc': ('nn', lambda a, n: arena_alloc_aligned(a, n, 8)), 'arena_mark': ('n', lambda a: p64(a + 16)),
        'arena_rewind': ('nn', arena_rewind), 'arena_reset': ('n', arena_reset),
        'arena_used': ('n', lambda a: p64(a + 16) - p64(a)), 'arena_left': ('n', lambda a: p64(a + 8) - p64(a + 16)),
        'pool_new': ('nn', pool_new), 'pool_at': ('nnn', pool_at), 'pool_alloc': ('n', pool_alloc),
        'pool_owns': ('nn', pool_owns), 'pool_free': ('nn', pool_free), 'pool_used': ('n', lambda p: p64(p + 40)),
        'pool_left': ('n', lambda p: p64(p + 8) - p64(p + 40)), 'pool_block_size': ('n', lambda p: p64(p)),
        'bytes_copy': ('nnn', bytes_copy), 'bytes_fill': ('nnn', bytes_fill), 'bytes_equal': ('nnn', bytes_equal),
        'c_mock': ('rr', lambda nm, f: (ffi.__setitem__('fn:' + text(nm), f), 0)[1]),
        'c_fn': ('rL', lambda nm, line: c_fn(text(nm), line)), 'c_call': ('rrL', c_call), 'c_export': ('r', lambda f: f),
        'c_string': ('r', lambda s: c_string(text(s))), 'c_text': ('n', c_text),
        '__shape_i8': ('n', lambda v: v - 256 if v >= 128 else v),
        '__shape_i16': ('n', lambda v: v - 65536 if v >= 32768 else v),
        '__shape_i32': ('n', lambda v: v - 0x1_0000_0000 if v >= 0x8000_0000 else v),
        '__shape_i64': ('n', lambda v: v - (1 << 64) if v >= (1 << 63) else v),
        'i2f': ('f', lambda x: whole(x)), 'f2i': ('f', f2i), 'fneg': ('f', lambda x: whole(-x)),
        'fabs': ('f', lambda x: whole(abs(x))), 'fsqrt': ('f', safe(lambda x: whole(math.sqrt(x)))),
        'fsin': ('f', safe(lambda x: whole(math.sin(x)))), 'fcos': ('f', safe(lambda x: whole(math.cos(x)))),
        'ftan': ('f', safe(lambda x: whole(math.tan(x)))), 'fexp': ('f', safe(lambda x: whole(math.exp(x)))),
        'flog': ('f', lambda x: whole(flog(x))), 'fpow': ('ff', safe(lambda x, y: whole(math.pow(x, y)))),
        'fceil': ('f', lambda x: whole(float(math.ceil(x))) if math.isfinite(x) else x),
        'ffloor': ('f', lambda x: whole(float(math.floor(x))) if math.isfinite(x) else x),
        'fround': ('f', fround),
    }

    def wrap(name, kinds, impl):
        arity = len(kinds.replace('L', ''))
        def call(args, line=0):
            if len(args) != arity:
                raise SdevError(f"{name}() takes {arity} argument{'' if arity == 1 else 's'}, got {len(args)}", line)
            conv = []
            for k, v in zip(kinds.replace('L', ''), args):
                conv.append(num(v) if k == 'n' else flt(v) if k == 'f' else v)
            if 'L' in kinds:
                conv.append(line)
            return impl(*conv)
        return SdevBuiltin(name, call, arity, arity)

    for name in LOWLEVEL_BUILTIN_NAMES:
        kinds, impl = table[name]
        builtins[name] = wrap(name, kinds, impl)

# ============= Statistics & data science (R-style) =============
# Line-for-line port of src/lang/builtins/stats.ts — keep the two in step.
# scripts/test-stats-parity.ts checks that both runtimes print the same text.

class _StatsError(Exception):
    pass

def _st_fail(msg):
    raise _StatsError(msg)

def _st_is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)

def _st_is_na(v):
    return v is None or (isinstance(v, float) and math.isnan(v))

def _st_is_fn(v):
    return isinstance(v, (SdevBuiltin, SdevUserFunc, SdevLambda, SdevBoundMethod))

def _st_is_dict(v):
    return isinstance(v, dict)

def _st_same(a, b):
    if isinstance(a, bool) != isinstance(b, bool):
        return False
    if _st_is_num(a) != _st_is_num(b):
        return False
    return a == b

def _st_class_attr(v):
    if not isinstance(v, dict):
        return []
    c = v.get('class')
    if isinstance(c, str):
        return [c]
    if isinstance(c, list):
        return [str(x) for x in c]
    return []

def _st_div(a, b):
    if b == 0:
        if a > 0: return math.inf
        if a < 0: return -math.inf
        return math.nan
    return a / b

def _st_pow(a, b):
    if a < 0 and math.floor(b) != b:
        return math.nan
    if a == 0 and b < 0:
        return math.inf
    try:
        return float(a) ** b
    except OverflowError:
        return math.inf

def _st_mod(a, b):
    if b == 0:
        return math.nan
    return a - math.floor(a / b) * b

def fmt_num(x, digits=4):
    if x is None:
        return 'NA'
    if isinstance(x, bool):
        return 'TRUE' if x else 'FALSE'
    if not _st_is_num(x):
        return str(x)
    if isinstance(x, float) and math.isnan(x):
        return 'NaN'
    if x == math.inf:
        return 'Inf'
    if x == -math.inf:
        return '-Inf'
    digits = int(digits)
    p = 10 ** digits
    r = math.floor(x * p + 0.5) / p
    s = f'{r:.{digits}f}'
    if '.' in s:
        s = s.rstrip('0')
        if s.endswith('.'):
            s = s[:-1]
    if s == '-0':
        s = '0'
    return s

def fmt_p(p, digits):
    if _st_is_num(p) and not (isinstance(p, float) and math.isnan(p)) and p < 10 ** -digits:
        return '<' + fmt_num(10 ** -digits, digits)
    return fmt_num(p, digits)

def _st_as_vec(v):
    if isinstance(v, list):
        return v
    if _st_is_factor(v):
        return _st_factor_values(v)
    return [v]

def _st_type_name(x):
    if x is None: return 'NA'
    if isinstance(x, bool): return 'logical'
    if _st_is_num(x): return 'number'
    if isinstance(x, str): return 'text'
    if isinstance(x, list): return 'list'
    return 'tome'

def _st_nums(v, na_rm):
    out = []
    for x in v:
        if _st_is_na(x):
            if na_rm: continue
            return None
        if isinstance(x, bool):
            out.append(1 if x else 0); continue
        if not _st_is_num(x):
            _st_fail('expected numbers, got ' + _st_type_name(x))
        out.append(x)
    return out

# ---------------- vectorized arithmetic with recycling ----------------
def _st_recycle(a, b, f):
    av, bv = isinstance(a, list), isinstance(b, list)
    if not av and not bv:
        return f(a, b)
    A, B = _st_as_vec(a), _st_as_vec(b)
    if len(A) == 0 or len(B) == 0:
        return []
    n = max(len(A), len(B))
    return [f(A[i % len(A)], B[i % len(B)]) for i in range(n)]

def _st_arith(op, x, y):
    if _st_is_na(x) or _st_is_na(y):
        if isinstance(x, float) and math.isnan(x): return math.nan
        if isinstance(y, float) and math.isnan(y): return math.nan
        return None
    a = (1 if x else 0) if isinstance(x, bool) else x
    b = (1 if y else 0) if isinstance(y, bool) else y
    if op == '+' and (isinstance(a, str) or isinstance(b, str)):
        return _st_text(a) + _st_text(b)
    if not _st_is_num(a) or not _st_is_num(b):
        _st_fail(f'cannot use {op} on {_st_type_name(a)} and {_st_type_name(b)}')
    if op == '+': return a + b
    if op == '-': return a - b
    if op == '*': return a * b
    if op == '/': return _st_div(a, b)
    if op == '^': return _st_pow(a, b)
    if op == '%': return _st_mod(a, b)
    _st_fail('unknown operator ' + op)

def _st_text(v):
    if _st_is_num(v):
        if isinstance(v, float) and v.is_integer():
            return str(int(v))
        return str(v)
    return str(v)

def _st_compare(op, x, y):
    if _st_is_na(x) or _st_is_na(y):
        return None
    if op == '==': return _st_same(x, y)
    if op == '!=': return not _st_same(x, y)
    sx, sy = isinstance(x, str), isinstance(y, str)
    if sx != sy:
        _st_fail(f'cannot compare {_st_type_name(x)} with {_st_type_name(y)}')
    if op == '<': return x < y
    if op == '<=': return x <= y
    if op == '>': return x > y
    if op == '>=': return x >= y
    _st_fail('unknown comparison ' + op)

def _st_logic(op, x, y):
    tx = None if _st_is_na(x) else bool(x)
    ty = None if _st_is_na(y) else bool(y)
    if op == 'and':
        if tx is False or ty is False: return False
        if tx is None or ty is None: return None
        return True
    if tx is True or ty is True: return True
    if tx is None or ty is None: return None
    return False

def _st_log(x):
    if x < 0: return math.nan
    if x == 0: return -math.inf
    return math.log(x)

def _st_log10(x):
    if x < 0: return math.nan
    if x == 0: return -math.inf
    return math.log10(x)

def _st_exp(x):
    try:
        return math.exp(x)
    except OverflowError:
        return math.inf

_ST_MATH1 = {
    'abs': abs, 'sqrt': lambda x: math.nan if x < 0 else math.sqrt(x), 'exp': _st_exp,
    'log': _st_log, 'log10': _st_log10,
    'floor': lambda x: math.floor(x), 'ceiling': lambda x: math.ceil(x),
    'sin': math.sin, 'cos': math.cos, 'tan': math.tan,
}

def _st_apply_math(name, v):
    f = _ST_MATH1.get(name)
    if f is None:
        _st_fail('unknown math function ' + name)
    def one(x):
        if _st_is_na(x):
            return math.nan if isinstance(x, float) else None
        if not _st_is_num(x):
            _st_fail(f'{name}() needs numbers, got {_st_type_name(x)}')
        if isinstance(x, float) and math.isinf(x) and name in ('floor', 'ceiling'):
            return x
        return f(x)
    return [one(x) for x in v] if isinstance(v, list) else one(v)

def _st_round_to(x, d):
    if _st_is_na(x):
        return x
    if not _st_is_num(x):
        _st_fail('round needs numbers')
    p = 10 ** int(d)
    return math.floor(x * p + 0.5) / p

# ---------------- basic statistics ----------------
def stat_sum(v, na_rm):
    xs = _st_nums(v, na_rm)
    if xs is None: return None
    s = 0
    for x in xs: s += x
    return s

def stat_mean(v, na_rm):
    xs = _st_nums(v, na_rm)
    if xs is None: return None
    if len(xs) == 0: return math.nan
    s = 0
    for x in xs: s += x
    return s / len(xs)

def stat_var(v, na_rm):
    xs = _st_nums(v, na_rm)
    if xs is None: return None
    if len(xs) < 2: return None
    m = 0
    for x in xs: m += x
    m /= len(xs)
    ss = 0
    for x in xs: ss += (x - m) * (x - m)
    return ss / (len(xs) - 1)

def stat_sd(v, na_rm):
    s = stat_var(v, na_rm)
    return None if s is None else math.sqrt(s)

def stat_quantile(v, p, na_rm):
    xs0 = _st_nums(v, na_rm)
    if xs0 is None: return None
    if len(xs0) == 0: return None
    if p < 0 or p > 1:
        _st_fail('quantile probability must be between 0 and 1')
    xs = sorted(xs0)
    h = (len(xs) - 1) * p
    lo = math.floor(h)
    if lo + 1 >= len(xs):
        return xs[-1]
    return xs[lo] + (h - lo) * (xs[lo + 1] - xs[lo])

def stat_median(v, na_rm):
    return stat_quantile(v, 0.5, na_rm)

def stat_min(v, na_rm):
    xs = _st_nums(v, na_rm)
    if xs is None or len(xs) == 0: return None
    m = xs[0]
    for x in xs:
        if x < m: m = x
    return m

def stat_max(v, na_rm):
    xs = _st_nums(v, na_rm)
    if xs is None or len(xs) == 0: return None
    m = xs[0]
    for x in xs:
        if x > m: m = x
    return m

def stat_cor(x, y):
    if len(x) != len(y):
        _st_fail('cor() needs two lists of the same length')
    a, b = [], []
    for i in range(len(x)):
        if _st_is_na(x[i]) or _st_is_na(y[i]):
            return None
        a.append(x[i]); b.append(y[i])
    ma, mb = stat_mean(a, False), stat_mean(b, False)
    sab = saa = sbb = 0
    for i in range(len(a)):
        sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2
    return sab / math.sqrt(saa * sbb)

def _st_cumsum(v):
    out = []
    s = 0
    for x in v:
        if s is None or _st_is_na(x):
            s = None; out.append(None); continue
        s += x; out.append(s)
    return out

def _st_seq_by(frm, to, by):
    if by == 0:
        _st_fail('seq_by() step cannot be 0')
    if (to - frm) * by < 0:
        return []
    n = math.floor((to - frm) / by + 1e-10)
    return [frm + i * by for i in range(n + 1)]

def _st_rep(x, times):
    src = _st_as_vec(x)
    out = []
    for _ in range(int(times)):
        out.extend(src)
    return out

# ---------------- sorting ----------------
def _st_cmp(a, b):
    na, nb = _st_is_na(a), _st_is_na(b)
    if na and nb: return 0
    if na: return 1
    if nb: return -1
    sa, sb = isinstance(a, str), isinstance(b, str)
    if sa and not sb: return 1
    if not sa and sb: return -1
    if sa:
        return -1 if a < b else (1 if a > b else 0)
    x = (1 if a else 0) if isinstance(a, bool) else a
    y = (1 if b else 0) if isinstance(b, bool) else b
    return -1 if x < y else (1 if x > y else 0)

def _st_order(v, desc):
    idx = list(range(len(v)))
    for i in range(1, len(idx)):
        cur = idx[i]; j = i - 1
        while j >= 0:
            c = _st_cmp(v[idx[j]], v[cur])
            if desc and not _st_is_na(v[idx[j]]) and not _st_is_na(v[cur]):
                c = -c
            if c <= 0: break
            idx[j + 1] = idx[j]; j -= 1
        idx[j + 1] = cur
    return idx

def _st_unique_sorted(v):
    seen = []
    for x in v:
        if _st_is_na(x): continue
        found = False
        for s in seen:
            if _st_same(s, x):
                found = True; break
        if not found: seen.append(x)
    return [seen[i] for i in _st_order(seen, False)]

# ---------------- factor ----------------
def _st_is_factor(v):
    ca = _st_class_attr(v)
    return len(ca) > 0 and ca[0] == 'factor'

def st_factor(values, levels):
    lv = _st_unique_sorted(values) if levels is None else list(levels)
    codes = []
    for x in values:
        if _st_is_na(x):
            codes.append(None); continue
        code = None
        for i in range(len(lv)):
            if _st_same(lv[i], x):
                code = i + 1; break
        codes.append(code)
    return {'class': 'factor', 'levels': lv, 'codes': codes}

def _st_factor_values(f):
    lv = f['levels']
    return [None if c is None else lv[int(c) - 1] for c in f['codes']]

# ---------------- data frame ----------------
def _st_is_df(v):
    ca = _st_class_attr(v)
    return len(ca) > 0 and ca[0] == 'data.frame'

def _st_need_df(v, who):
    if not _st_is_df(v):
        _st_fail(f'{who}() needs a data frame (make one with data_frame)')
    return v

def _st_nrow(df):
    return len(df['columns'][df['names'][0]]) if df['names'] else 0

def st_data_frame(cols):
    if not isinstance(cols, dict):
        _st_fail('data_frame() takes a tome of columns, e.g. :: "x": [1, 2], "y": ["a", "b"] ;;')
    names = list(cols.keys())
    columns = {}
    n = -1
    for k in names:
        v = _st_as_vec(cols[k])
        if len(v) > n: n = len(v)
    for k in names:
        v = _st_as_vec(cols[k])
        if len(v) != n and len(v) != 1:
            _st_fail(f'column "{k}" has {len(v)} values but others have {n}')
        columns[k] = list(v) if len(v) == n else _st_rep(v, n)
    return {'class': 'data.frame', 'names': names, 'columns': columns}

def _st_make_df(names, columns, groups=None):
    df = {'class': 'data.frame', 'names': list(names), 'columns': columns}
    if groups:
        df['groups'] = list(groups)
    return df

def _st_column(df, name):
    if name not in df['names']:
        _st_fail(f'no column named "{name}" (columns: {", ".join(df["names"])})')
    return df['columns'][name]

def _st_take(df, rows):
    cols = {}
    for k in df['names']:
        cols[k] = [df['columns'][k][i] for i in rows]
    return _st_make_df(df['names'], cols, df.get('groups'))

def _st_row(df, i):
    return {k: df['columns'][k][i] for k in df['names']}

_ST_NUM_RE = re.compile(r'^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$')

def st_read_csv_text(text):
    rows = []
    field, row, q = '', [], False
    i = 0
    while i < len(text):
        c = text[i]
        if q:
            if c == '"' and i + 1 < len(text) and text[i + 1] == '"':
                field += '"'; i += 1
            elif c == '"':
                q = False
            else:
                field += c
            i += 1
            continue
        if c == '"':
            q = True
        elif c == ',':
            row.append(field); field = ''
        elif c == '\n' or c == '\r':
            if c == '\r' and i + 1 < len(text) and text[i + 1] == '\n':
                i += 1
            row.append(field); field = ''
            if not (len(row) == 1 and row[0] == ''):
                rows.append(row)
            row = []
        else:
            field += c
        i += 1
    row.append(field)
    if not (len(row) == 1 and row[0] == ''):
        rows.append(row)
    if len(rows) == 0:
        _st_fail('read_csv_text(): no header row')
    names = [s.strip() for s in rows[0]]
    cols = {}
    for j, nm in enumerate(names):
        raw = [(r[j].strip() if j < len(r) else '') for r in rows[1:]]
        all_num = all(s == '' or s == 'NA' or _ST_NUM_RE.match(s) for s in raw)
        def conv(s):
            if s == '' or s == 'NA': return None
            if all_num:
                f = float(s)
                return int(f) if f.is_integer() and abs(f) < 2 ** 53 else f
            return s
        cols[nm] = [conv(s) for s in raw]
    return _st_make_df(names, cols)

def _st_cell(v):
    if _st_is_na(v):
        return 'NaN' if isinstance(v, float) else 'NA'
    if isinstance(v, bool):
        return 'TRUE' if v else 'FALSE'
    if _st_is_num(v):
        return fmt_num(v, 4)
    return str(v)

def _st_pad_l(s, w):
    return ' ' * max(0, w - len(s)) + s

def _st_pad_r(s, w):
    return s + ' ' * max(0, w - len(s))

def df_to_text(df, max_rows):
    n = _st_nrow(df)
    shown = min(n, int(max_rows))
    idx_w = len(str(shown))
    cols = []
    for k in df['names']:
        cells = [_st_cell(df['columns'][k][i]) for i in range(shown)]
        w = len(k)
        for c in cells:
            if len(c) > w: w = len(c)
        is_num = all(_st_is_na(v) or _st_is_num(v) for v in df['columns'][k])
        cols.append((k, cells, w, is_num))
    lines = []
    lines.append(' ' * idx_w + ''.join(' ' + (_st_pad_l(k, w) if num else _st_pad_r(k, w)) for k, cells, w, num in cols))
    for i in range(shown):
        lines.append(_st_pad_l(str(i + 1), idx_w) + ''.join(' ' + (_st_pad_l(cells[i], w) if num else _st_pad_r(cells[i], w)) for k, cells, w, num in cols))
    if n > shown:
        lines.append(f'... {n - shown} more rows')
    return '\n'.join(l.rstrip() for l in lines)

# ---------------- column expressions (data masking) ----------------
def _st_lex(src):
    out = []
    i = 0
    n = len(src)
    def at(k):
        return src[k] if k < n else ''
    while i < n:
        c = src[i]
        if c in ' \t\n':
            i += 1; continue
        if ('0' <= c <= '9') or (c == '.' and '0' <= at(i + 1) <= '9' and at(i + 1) != ''):
            j = i
            while j < n and (('0' <= src[j] <= '9') or src[j] == '.'):
                j += 1
            if at(j) in ('e', 'E') and at(j) != '':
                j += 1
                if at(j) in ('-', '+') and at(j) != '':
                    j += 1
                while j < n and '0' <= src[j] <= '9':
                    j += 1
            out.append(('num', src[i:j])); i = j; continue
        if c == '"' or c == "'":
            j = i + 1; s = ''
            while j < n and src[j] != c:
                if src[j] == '\\' and j + 1 < n:
                    s += src[j + 1]; j += 2; continue
                s += src[j]; j += 1
            if j >= n:
                _st_fail('unclosed text in expression: ' + src)
            out.append(('str', s)); i = j + 1; continue
        if c == '`':
            j = src.find('`', i + 1)
            if j < 0:
                _st_fail('unclosed `name` in expression')
            out.append(('id', src[i + 1:j])); i = j + 1; continue
        if re.match(r'[A-Za-z_]', c):
            j = i
            while j < n and re.match(r'[A-Za-z0-9_.]', src[j]):
                j += 1
            w = src[i:j]
            if w in ('and', 'or', 'not'): out.append(('op', w))
            elif w in ('TRUE', 'yep'): out.append(('bool', '1'))
            elif w in ('FALSE', 'nope'): out.append(('bool', '0'))
            elif w in ('NA', 'void'): out.append(('na', ''))
            else: out.append(('id', w))
            i = j; continue
        two = src[i:i + 2]
        if two in ('==', '!=', '<=', '>=', '&&', '||'):
            out.append(('op', 'and' if two == '&&' else ('or' if two == '||' else two))); i += 2; continue
        if c in '+-*/^%<>!&|(),~:':
            v = 'and' if c == '&' else ('or' if c == '|' else ('not' if c == '!' else c))
            out.append(('op', v)); i += 1; continue
        _st_fail(f'unexpected "{c}" in expression: {src}')
    return out

def _st_parse(src):
    toks = _st_lex(src)
    pos = [0]
    def peek(v):
        p = pos[0]
        return p < len(toks) and toks[p][0] == 'op' and toks[p][1] == v
    def take(v):
        if not peek(v):
            _st_fail(f'expected "{v}" in expression: {src}')
        pos[0] += 1
    def or_e():
        a = and_e()
        while peek('or'):
            pos[0] += 1; a = {'k': 'logic', 'op': 'or', 'a': a, 'b': and_e()}
        return a
    def and_e():
        a = not_e()
        while peek('and'):
            pos[0] += 1; a = {'k': 'logic', 'op': 'and', 'a': a, 'b': not_e()}
        return a
    def not_e():
        if peek('not'):
            pos[0] += 1; return {'k': 'not', 'a': not_e()}
        return cmp_e()
    def cmp_e():
        a = add_e()
        for op in ('==', '!=', '<=', '>=', '<', '>'):
            if peek(op):
                pos[0] += 1; return {'k': 'cmp', 'op': op, 'a': a, 'b': add_e()}
        return a
    def add_e():
        a = mul_e()
        while peek('+') or peek('-'):
            op = toks[pos[0]][1]; pos[0] += 1; a = {'k': 'arith', 'op': op, 'a': a, 'b': mul_e()}
        return a
    def mul_e():
        a = un_e()
        while peek('*') or peek('/') or peek('%'):
            op = toks[pos[0]][1]; pos[0] += 1; a = {'k': 'arith', 'op': op, 'a': a, 'b': un_e()}
        return a
    def un_e():
        if peek('-'):
            pos[0] += 1; return {'k': 'neg', 'a': un_e()}
        return pow_e()
    def pow_e():
        a = prim()
        if peek('^'):
            pos[0] += 1; return {'k': 'arith', 'op': '^', 'a': a, 'b': un_e()}
        return a
    def prim():
        if pos[0] >= len(toks):
            _st_fail('expression ends too early: ' + src)
        t = toks[pos[0]]; pos[0] += 1
        if t[0] == 'num':
            f = float(t[1])
            return {'k': 'lit', 'v': int(f) if f.is_integer() and abs(f) < 2 ** 53 else f}
        if t[0] == 'str': return {'k': 'lit', 'v': t[1]}
        if t[0] == 'bool': return {'k': 'lit', 'v': t[1] == '1'}
        if t[0] == 'na': return {'k': 'lit', 'v': None}
        if t[0] == 'op' and t[1] == '(':
            e = or_e(); take(')'); return e
        if t[0] == 'id':
            if peek('('):
                pos[0] += 1
                args = []
                if not peek(')'):
                    args.append(or_e())
                    while peek(','):
                        pos[0] += 1; args.append(or_e())
                take(')')
                return {'k': 'call', 'name': t[1], 'args': args}
            return {'k': 'col', 'name': t[1]}
        _st_fail(f'unexpected "{t[1]}" in expression: {src}')
    e = or_e()
    if pos[0] < len(toks):
        _st_fail(f'unexpected "{toks[pos[0]][1]}" in expression: {src}')
    return e

_ST_AGGS = {
    'mean': stat_mean, 'sum': stat_sum, 'sd': stat_sd, 'var': stat_var, 'median': stat_median,
    'min': stat_min, 'max': stat_max,
}

def _st_eval_call(name, args, sc):
    def ev(i):
        return _st_eval(args[i], sc)
    def need(k):
        if len(args) != k:
            _st_fail(f'{name}() takes {k} argument{"" if k == 1 else "s"} in an expression')
    if name == 'n':
        need(0); return sc['n']
    if name in ('I', 'c'):
        need(1); return ev(0)
    if name in _ST_MATH1:
        need(1); return _st_apply_math(name, ev(0))
    if name == 'round':
        v = ev(0); d = ev(1) if len(args) > 1 else 0
        return [_st_round_to(x, d) for x in v] if isinstance(v, list) else _st_round_to(v, d)
    if name == 'is_na':
        need(1); v = ev(0)
        return [_st_is_na(x) for x in v] if isinstance(v, list) else _st_is_na(v)
    if name == 'ifelse':
        need(3)
        c, a, b = ev(0), ev(1), ev(2)
        if not isinstance(c, list):
            return None if _st_is_na(c) else (a if c else b)
        av, bv = _st_as_vec(a), _st_as_vec(b)
        return [None if _st_is_na(ci) else (av[i % len(av)] if ci else bv[i % len(bv)]) for i, ci in enumerate(c)]
    if name in _ST_AGGS:
        v = _st_as_vec(ev(0))
        na_rm = bool(ev(1)) if len(args) > 1 else False
        return _ST_AGGS[name](v, na_rm)
    if name == 'length':
        need(1); return len(_st_as_vec(ev(0)))
    if name == 'n_distinct':
        need(1); return len(_st_unique_sorted(_st_as_vec(ev(0))))
    _st_fail(f'unknown function {name}() in expression')

def _st_eval(nd, sc):
    k = nd['k']
    if k == 'lit':
        return nd['v']
    if k == 'col':
        name = nd['name']
        if name in sc['df']['names']:
            return sc['df']['columns'][name]
        if sc['env'] is not None and name in sc['env']:
            return sc['env'][name]
        _st_fail(f'unknown column "{name}" (columns: {", ".join(sc["df"]["names"])})')
    if k == 'neg':
        return _st_recycle(_st_eval(nd['a'], sc), -1, lambda x, y: _st_arith('*', x, y))
    if k == 'not':
        v = _st_eval(nd['a'], sc)
        one = lambda x: None if _st_is_na(x) else (not x)
        return [one(x) for x in v] if isinstance(v, list) else one(v)
    if k == 'arith':
        return _st_recycle(_st_eval(nd['a'], sc), _st_eval(nd['b'], sc), lambda x, y: _st_arith(nd['op'], x, y))
    if k == 'cmp':
        return _st_recycle(_st_eval(nd['a'], sc), _st_eval(nd['b'], sc), lambda x, y: _st_compare(nd['op'], x, y))
    if k == 'logic':
        return _st_recycle(_st_eval(nd['a'], sc), _st_eval(nd['b'], sc), lambda x, y: _st_logic(nd['op'], x, y))
    if k == 'call':
        return _st_eval_call(nd['name'], nd['args'], sc)
    _st_fail('bad expression')

def _st_eval_in(df, expr, env):
    return _st_eval(_st_parse(expr), {'df': df, 'env': env, 'n': _st_nrow(df)})

def _st_full(v, n):
    vv = _st_as_vec(v)
    if len(vv) == n:
        return list(vv)
    if len(vv) == 1:
        return _st_rep(vv, n)
    _st_fail(f'expression gave {len(vv)} values for {n} rows')

# ---------------- data frame verbs ----------------
def _st_row_mask(df, cond, call, env):
    n = _st_nrow(df)
    if _st_is_fn(cond):
        return [call(cond, [_st_row(df, i)]) for i in range(n)]
    if not isinstance(cond, str):
        _st_fail('give a condition as text, e.g. "age > 30", or as a function row -> ...')
    return _st_full(_st_eval_in(df, cond, env), n)

def _st_group_keys(df):
    by = df.get('groups') or []
    n = _st_nrow(df)
    keys, groups, vals = [], [], []
    for i in range(n):
        vs = [df['columns'][g][i] for g in by]
        key = '\u0001'.join(_st_cell(v) for v in vs)
        if key in keys:
            gi = keys.index(key)
        else:
            keys.append(key); groups.append([]); vals.append(vs); gi = len(keys) - 1
        groups[gi].append(i)
    order = list(range(len(vals)))
    for i in range(1, len(order)):
        cur = order[i]; j = i - 1
        while j >= 0:
            c = 0
            g = 0
            while g < len(by) and c == 0:
                c = _st_cmp(vals[order[j]][g], vals[cur][g]); g += 1
            if c <= 0: break
            order[j + 1] = order[j]; j -= 1
        order[j + 1] = cur
    return {'keys': [keys[i] for i in order], 'groups': [groups[i] for i in order], 'vals': [vals[i] for i in order]}

def _st_summarise(df, specs, env, call):
    by = df.get('groups') or []
    if by:
        g = _st_group_keys(df)
    else:
        g = {'groups': [list(range(_st_nrow(df)))], 'vals': [[]]}
    names = list(by)
    cols = {}
    for bi, b in enumerate(by):
        cols[b] = [v[bi] for v in g['vals']]
    for name in specs.keys():
        names.append(name)
        out = []
        for rows in g['groups']:
            sub = _st_take(df, rows)
            spec = specs[name]
            v = call(spec, [sub]) if _st_is_fn(spec) else _st_eval_in(sub, _st_text(spec), env)
            if isinstance(v, list):
                if len(v) != 1:
                    _st_fail(f'summary "{name}" must give one value per group')
                v = v[0]
            out.append(v)
        cols[name] = out
    return _st_make_df(names, cols)

def _st_tabulate(v):
    vals = _st_as_vec(v)
    lv = v['levels'] if _st_is_factor(v) else _st_unique_sorted(vals)
    counts = [len([x for x in vals if _st_same(x, l)]) for l in lv]
    cols = {'value': list(lv), 'n': counts}
    nas = len([x for x in vals if _st_is_na(x)])
    if nas > 0:
        cols['value'].append(None); cols['n'].append(nas)
    return _st_make_df(['value', 'n'], cols)

# ---------------- matrices & arrays ----------------
def _st_mat_new(data, nrow, ncol, byrow):
    if len(data) == 0:
        _st_fail('mat_new() needs data')
    nrow, ncol = int(nrow), int(ncol)
    m = []
    for i in range(nrow):
        m.append([data[(i * ncol + j if byrow else j * nrow + i) % len(data)] for j in range(ncol)])
    return m

def _st_need_mat(v, who):
    if not isinstance(v, list) or len(v) == 0 or not all(isinstance(r, list) for r in v):
        _st_fail(f'{who}() needs a matrix (a list of rows)')
    w = len(v[0])
    if not all(len(r) == w for r in v):
        _st_fail(f'{who}(): all rows must have the same length')
    return v

def _st_mat_t(a):
    return [[a[i][j] for i in range(len(a))] for j in range(len(a[0]))]

def _st_mat_mul(a, b):
    if len(a[0]) != len(b):
        _st_fail(f'mat_mul(): {len(a)}x{len(a[0])} times {len(b)}x{len(b[0])} does not fit')
    out = []
    for i in range(len(a)):
        r = []
        for j in range(len(b[0])):
            s = 0
            for k in range(len(b)):
                s += a[i][k] * b[k][j]
            r.append(s)
        out.append(r)
    return out

def _st_mat_inv(a0):
    n = len(a0)
    if len(a0[0]) != n:
        _st_fail('mat_inv() needs a square matrix')
    a = [list(r) for r in a0]
    inv = [[1 if i == j else 0 for j in range(n)] for i in range(n)]
    scale = 0
    for r in a:
        for x in r:
            if abs(x) > scale: scale = abs(x)
    for c in range(n):
        piv = c
        for r in range(c + 1, n):
            if abs(a[r][c]) > abs(a[piv][c]): piv = r
        if abs(a[piv][c]) <= 1e-10 * (scale or 1):
            _st_fail('matrix is singular (columns depend on each other)')
        if piv != c:
            a[c], a[piv] = a[piv], a[c]
            inv[c], inv[piv] = inv[piv], inv[c]
        d = a[c][c]
        for j in range(n):
            a[c][j] /= d; inv[c][j] /= d
        for r in range(n):
            if r == c: continue
            f = a[r][c]
            if f == 0: continue
            for j in range(n):
                a[r][j] -= f * a[c][j]; inv[r][j] -= f * inv[c][j]
    return inv

def _st_array_new(data, dims):
    total = 1
    for d in dims: total *= int(d)
    out = [data[i % len(data)] if data else None for i in range(total)]
    return {'class': 'array', 'dim': [int(d) for d in dims], 'data': out}

def _st_array_index(a, idx):
    dims = a['dim']
    if len(idx) != len(dims):
        _st_fail(f'array has {len(dims)} dimensions, got {len(idx)} indexes')
    off, mul = 0, 1
    for k in range(len(dims)):
        if idx[k] < 1 or idx[k] > dims[k]:
            _st_fail(f'index {_st_text(idx[k])} is outside 1..{dims[k]}')
        off += (int(idx[k]) - 1) * mul; mul *= dims[k]
    return off

# ---------------- distributions ----------------
def _st_lgamma(x):
    g = [76.18009172947146, -86.50532032941678, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953]
    y = x
    tmp0 = x + 5.5
    tmp = tmp0 - (x + 0.5) * math.log(tmp0)
    ser = 1.000000000190015
    for j in range(6):
        y += 1; ser += g[j] / y
    return -tmp + math.log(2.5066282746310007 * ser / x)

def _st_betacf(a, b, x):
    qab, qap, qam = a + b, a + 1, a - 1
    c = 1; d = 1 - qab * x / qap
    if abs(d) < 1e-300: d = 1e-300
    d = 1 / d; h = d
    for m in range(1, 301):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1 + aa * d
        if abs(d) < 1e-300: d = 1e-300
        c = 1 + aa / c
        if abs(c) < 1e-300: c = 1e-300
        d = 1 / d; h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1 + aa * d
        if abs(d) < 1e-300: d = 1e-300
        c = 1 + aa / c
        if abs(c) < 1e-300: c = 1e-300
        d = 1 / d; dl = d * c; h *= dl
        if abs(dl - 1) < 3e-14: break
    return h

def _st_ibeta(a, b, x):
    if x <= 0: return 0
    if x >= 1: return 1
    bt = math.exp(_st_lgamma(a + b) - _st_lgamma(a) - _st_lgamma(b) + a * math.log(x) + b * math.log(1 - x))
    if x < (a + 1) / (a + b + 2):
        return bt * _st_betacf(a, b, x) / a
    return 1 - bt * _st_betacf(b, a, 1 - x) / b

def _st_pt2(t, df):
    if math.isinf(t) or math.isnan(t): return 0
    return _st_ibeta(df / 2, 0.5, df / (df + t * t))

def _st_pf(f, d1, d2):
    if f <= 0: return 1
    return _st_ibeta(d2 / 2, d1 / 2, d2 / (d2 + d1 * f))

def _st_gamma_q(a, x):
    if x <= 0: return 1
    if x < a + 1:
        s = 1 / a; dl = s; ap = a
        for _ in range(500):
            ap += 1; dl *= x / ap; s += dl
            if abs(dl) < abs(s) * 3e-14: break
        return 1 - s * math.exp(-x + a * math.log(x) - _st_lgamma(a))
    b = x + 1 - a; c = 1e300; d = 1 / b; h = d
    for i in range(1, 501):
        an = -i * (i - a); b += 2
        d = an * d + b
        if abs(d) < 1e-300: d = 1e-300
        c = b + an / c
        if abs(c) < 1e-300: c = 1e-300
        d = 1 / d; dl = d * c; h *= dl
        if abs(dl - 1) < 3e-14: break
    return math.exp(-x + a * math.log(x) - _st_lgamma(a)) * h

# ---------------- formulas & linear models ----------------
def _st_split_top(s, seps):
    parts, signs = [], []
    depth = 0; cur = ''; sign = '+'
    for c in s:
        if c == '(': depth += 1
        if c == ')': depth -= 1
        if depth == 0 and c in seps:
            if cur.strip() != '' or len(parts) > 0:
                parts.append(cur.strip()); signs.append(sign)
            sign = c; cur = ''
            continue
        cur += c
    parts.append(cur.strip()); signs.append(sign)
    return parts, signs

def st_formula_terms(rhs, df, response):
    parts, signs = _st_split_top(rhs, '+-')
    intercept = True
    terms = []
    drop = []
    for i, p in enumerate(parts):
        if p == '': continue
        if p == '1':
            intercept = intercept if signs[i] == '+' else False
            continue
        if p == '0':
            intercept = False; continue
        expanded = []
        if p == '.':
            expanded = [k for k in df['names'] if k != response]
        else:
            star = _st_split_top(p, '*')[0]
            if len(star) > 1:
                n = len(star)
                for mask in range(1, 1 << n):
                    expanded.append(':'.join(star[b] for b in range(n) if mask & (1 << b)))
            else:
                expanded.append(':'.join(_st_split_top(p, ':')[0]))
        for t in expanded:
            if signs[i] == '-':
                drop.append(t)
            elif t not in terms:
                terms.append(t)
    kept = [t for t in terms if t not in drop]
    order = lambda t: len(_st_split_top(t, ':')[0])
    srt = []
    for k in range(1, 9):
        for t in kept:
            if order(t) == k: srt.append(t)
    return srt, intercept

def _st_term_columns(df, part, xlev, rows):
    v = _st_full(_st_eval_in(df, part, None), _st_nrow(df))
    vals = [v[i] for i in rows]
    categorical = _st_is_factor(v) or any(isinstance(x, str) for x in vals) or any(isinstance(x, bool) for x in vals)
    if not categorical:
        return [part], [list(vals)]
    norm = lambda x: ('TRUE' if x else 'FALSE') if isinstance(x, bool) else x
    if part not in xlev:
        xlev[part] = _st_unique_sorted([norm(x) for x in vals])
    lv = xlev[part]
    names, cols = [], []
    for k in range(1, len(lv)):
        names.append(part + _st_text(lv[k]))
        cols.append([1 if _st_same(norm(x), lv[k]) else 0 for x in vals])
    return names, cols

def _st_design(formula, df, xlev_in, with_response, terms_in=None):
    tilde = formula.find('~')
    if tilde < 0:
        _st_fail('a formula needs "~", e.g. "y ~ x1 + x2"')
    y_name = formula[:tilde].strip()
    rhs = formula[tilde + 1:].strip()
    terms, intercept = terms_in if terms_in is not None else st_formula_terms(rhs, df, y_name)
    n = _st_nrow(df)
    used = []
    if with_response:
        used.append(_st_full(_st_eval_in(df, y_name, None), n))
    parts = []
    for t in terms:
        for f in _st_split_top(t, ':')[0]:
            if f not in parts: parts.append(f)
    for f in parts:
        used.append(_st_full(_st_eval_in(df, f, None), n))
    rows = [i for i in range(n) if all(not _st_is_na(c[i]) for c in used)]
    xlev = dict(xlev_in) if xlev_in else {}
    names, cols = [], []
    if intercept:
        names.append('(Intercept)'); cols.append([1 for _ in rows])
    for t in terms:
        fs = _st_split_top(t, ':')[0]
        acc_names, acc_cols = [''], [[1 for _ in rows]]
        for f in fs:
            tn, tc = _st_term_columns(df, f, xlev, rows)
            nn, nc = [], []
            for a in range(len(acc_names)):
                for b in range(len(tn)):
                    nn.append(tn[b] if acc_names[a] == '' else acc_names[a] + ':' + tn[b])
                    nc.append([x * tc[b][i] for i, x in enumerate(acc_cols[a])])
            acc_names, acc_cols = nn, nc
        names.extend(acc_names); cols.extend(acc_cols)
    X = [[c[i] for c in cols] for i in range(len(rows))]
    y = None
    if with_response:
        yc = used[0]
        y = [yc[i] for i in rows]
        if any(not _st_is_num(v) for v in y):
            _st_fail(f'the response "{y_name}" must be numeric')
    return {'X': X, 'names': names, 'rows': rows, 'y': y, 'y_name': y_name, 'terms': terms, 'intercept': intercept, 'xlev': xlev}

def st_lm(formula, df):
    d = _st_design(formula, df, None, True)
    n, p = len(d['X']), len(d['names'])
    if p == 0:
        _st_fail('the model has no terms')
    if n <= p:
        _st_fail(f'not enough complete rows ({n}) for {p} coefficients')
    Xt = _st_mat_t(d['X'])
    XtXi = _st_mat_inv(_st_mat_mul(Xt, d['X']))
    Xty = _st_mat_mul(Xt, [[v] for v in d['y']])
    beta = [r[0] for r in _st_mat_mul(XtXi, Xty)]
    fitted = []
    for row in d['X']:
        s = 0
        for j in range(p): s += row[j] * beta[j]
        fitted.append(s)
    resid = [v - fitted[i] for i, v in enumerate(d['y'])]
    rss = 0
    for r in resid: rss += r * r
    df_res = n - p
    sigma2 = rss / df_res
    ym = stat_mean(d['y'], False)
    tss = 0
    for v in d['y']:
        tss += (v - ym) * (v - ym) if d['intercept'] else v * v
    r2 = 0 if tss == 0 else 1 - rss / tss
    df_model = p - 1 if d['intercept'] else p
    adj = 1 - (1 - r2) * ((n - (1 if d['intercept'] else 0)) / df_res)
    se = [math.sqrt(sigma2 * XtXi[j][j]) for j in range(p)]
    tv = [beta[j] / se[j] for j in range(p)]
    pv = [_st_pt2(t, df_res) for t in tv]
    fstat = ((tss - rss) / df_model) / sigma2 if df_model > 0 else None
    return {
        'class': 'lm', 'formula': formula, 'response': d['y_name'], 'terms': d['terms'], 'intercept': d['intercept'], 'xlevels': d['xlev'],
        'coef_names': d['names'], 'coefficients': beta, 'std_errors': se, 't_values': tv, 'p_values': pv,
        'fitted': fitted, 'residuals': resid, 'rows': [i + 1 for i in d['rows']], 'sigma': math.sqrt(sigma2), 'df_residual': df_res,
        'r_squared': r2, 'adj_r_squared': adj, 'f_statistic': fstat, 'f_df': [df_model, df_res],
        'f_p_value': None if fstat is None else _st_pf(fstat, df_model, df_res), 'n': n,
    }

def _st_need_model(m, who):
    if 'lm' not in _st_class_attr(m):
        _st_fail(f'{who}() needs a model made with lm()')
    return m

def st_predict(m, df):
    formula = str(m['formula'])
    tilde = formula.find('~')
    d = _st_design('~' + formula[tilde + 1:], df, m['xlevels'], False, (m['terms'], bool(m['intercept'])))
    names, beta = m['coef_names'], m['coefficients']
    out = [None] * _st_nrow(df)
    for k, ri in enumerate(d['rows']):
        s = 0
        for j in range(len(names)):
            col = d['names'].index(names[j]) if names[j] in d['names'] else -1
            s += (d['X'][k][col] if col >= 0 else 0) * beta[j]
        out[ri] = s
    return out

def _st_stars(p):
    if p < 0.001: return '***'
    if p < 0.01: return '**'
    if p < 0.05: return '*'
    if p < 0.1: return '.'
    return ''

def _st_lm_summary(m):
    names = m['coef_names']
    rows = [[nm, fmt_num(m['coefficients'][j], 4), fmt_num(m['std_errors'][j], 4), fmt_num(m['t_values'][j], 3),
             fmt_p(m['p_values'][j], 4) + ' ' + _st_stars(m['p_values'][j])] for j, nm in enumerate(names)]
    head = ['', 'Estimate', 'Std. Error', 't value', 'Pr(>|t|)']
    w = [max([len(h)] + [len(r[k]) for r in rows]) for k, h in enumerate(head)]
    line = lambda r: '  '.join((_st_pad_r(c, w[k]) if k == 0 else _st_pad_l(c, w[k])) for k, c in enumerate(r)).rstrip()
    resid = m['residuals']
    out = [
        f'Call: lm({m["formula"]})', '',
        'Residuals:',
        f'  Min {fmt_num(stat_min(resid, False), 4)}  1Q {fmt_num(stat_quantile(resid, 0.25, False), 4)}  Median {fmt_num(stat_median(resid, False), 4)}  3Q {fmt_num(stat_quantile(resid, 0.75, False), 4)}  Max {fmt_num(stat_max(resid, False), 4)}',
        '', 'Coefficients:', line(head)] + [line(r) for r in rows] + [
        "Signif. codes: 0 '***' 0.001 '**' 0.01 '*' 0.05 '.' 0.1",
        '',
        f'Residual standard error: {fmt_num(m["sigma"], 4)} on {m["df_residual"]} degrees of freedom',
        f'Multiple R-squared: {fmt_num(m["r_squared"], 4)}, Adjusted R-squared: {fmt_num(m["adj_r_squared"], 4)}',
    ]
    if m['f_statistic'] is not None:
        fd = m['f_df']
        out.append(f'F-statistic: {fmt_num(m["f_statistic"], 3)} on {fd[0]} and {fd[1]} DF, p-value: {fmt_p(m["f_p_value"], 6)}')
    return '\n'.join(out)

def _st_numeric_summary(v):
    xs = [x for x in v if not _st_is_na(x)]
    nas = len(v) - len(xs)
    parts = [('Min.', stat_min(xs, False)), ('1st Qu.', stat_quantile(xs, 0.25, False)), ('Median', stat_median(xs, False)),
             ('Mean', stat_mean(xs, False)), ('3rd Qu.', stat_quantile(xs, 0.75, False)), ('Max.', stat_max(xs, False))]
    if nas > 0:
        parts.append(("NA's", nas))
    cells = []
    for k, v2 in parts:
        s = fmt_num(v2, 4); w = max(len(k), len(s))
        cells.append((_st_pad_l(k, w), _st_pad_l(s, w)))
    return '  '.join(c[0] for c in cells) + '\n' + '  '.join(c[1] for c in cells)

def _st_factor_summary(f):
    t = _st_tabulate(f)
    return '\n'.join(f'{_st_cell(l)}: {t["columns"]["n"][i]}' for i, l in enumerate(t['columns']['value']))

def _st_df_summary(df):
    blocks = []
    for k in df['names']:
        col = df['columns'][k]
        if all(_st_is_na(x) or _st_is_num(x) for x in col):
            body = _st_numeric_summary(col)
        else:
            t = _st_tabulate(col)
            parts = [f'{_st_cell(l)}: {t["columns"]["n"][i]}' for i, l in enumerate(t['columns']['value'])]
            body = '  '.join(parts[:6]) + (f'  (+{len(parts) - 6} more)' if len(parts) > 6 else '')
        blocks.append(f'{k}\n{body}')
    return f'data frame: {_st_nrow(df)} rows x {len(df["names"])} columns\n\n' + '\n\n'.join(blocks)

# ---------------- hypothesis tests & domain packages ----------------
def st_t_test(x, y, mu):
    a = _st_nums(x, True)
    if len(a) < 2:
        _st_fail('t_test() needs at least 2 values')
    if y is None:
        m, s = stat_mean(a, False), stat_sd(a, False)
        t = (m - mu) / (s / math.sqrt(len(a)))
        df = len(a) - 1
        return {'class': 'htest', 'method': 'One Sample t-test', 'statistic': t, 'df': df, 'p_value': _st_pt2(t, df), 'estimate': m}
    b = _st_nums(y, True)
    if len(b) < 2:
        _st_fail('t_test() needs at least 2 values in each group')
    ma, mb = stat_mean(a, False), stat_mean(b, False)
    va, vb = stat_var(a, False) / len(a), stat_var(b, False) / len(b)
    t = (ma - mb - mu) / math.sqrt(va + vb)
    df = (va + vb) * (va + vb) / (va * va / (len(a) - 1) + vb * vb / (len(b) - 1))
    return {'class': 'htest', 'method': 'Welch Two Sample t-test', 'statistic': t, 'df': df, 'p_value': _st_pt2(t, df), 'estimate': [ma, mb]}

def st_chisq_test(table):
    m = _st_need_mat(table, 'chisq_test')
    R, C = len(m), len(m[0])
    rs = [sum(r) for r in m]
    cs = []
    for j in range(C):
        s = 0
        for i in range(R): s += m[i][j]
        cs.append(s)
    tot = 0
    for s in rs: tot += s
    x2 = 0
    for i in range(R):
        for j in range(C):
            e = rs[i] * cs[j] / tot
            if e == 0:
                _st_fail('chisq_test(): a row or column is all zero')
            x2 += (m[i][j] - e) ** 2 / e
    df = (R - 1) * (C - 1)
    return {'class': 'htest', 'method': "Pearson's Chi-squared test", 'statistic': x2, 'df': df, 'p_value': _st_gamma_q(df / 2, x2 / 2)}

def _st_htest_text(h):
    out = [str(h['method']), f't = {fmt_num(h["statistic"], 4)}, df = {fmt_num(h["df"], 4)}, p-value = {fmt_p(h["p_value"], 6)}']
    if 'Chi' in str(h['method']):
        out[1] = f'X-squared = {fmt_num(h["statistic"], 4)}, df = {fmt_num(h["df"], 4)}, p-value = {fmt_p(h["p_value"], 6)}'
    est = h.get('estimate', '__none__')
    if isinstance(est, list):
        out.append('means: ' + ' '.join(fmt_num(e, 4) for e in est))
    elif est != '__none__':
        out.append(f'mean: {fmt_num(est, 4)}')
    return '\n'.join(out)

def st_km_fit(times, events):
    t, e = _st_nums(times, False), _st_nums(events, False)
    if t is None or e is None:
        _st_fail('km_fit(): times and events cannot have missing values')
    if len(t) != len(e):
        _st_fail('km_fit(): times and events must have the same length')
    uniq = _st_unique_sorted(t)
    out_t, risk, ev, surv = [], [], [], []
    s = 1
    for u in uniq:
        at_risk = 0; d = 0
        for i in range(len(t)):
            if t[i] >= u: at_risk += 1
            if t[i] == u and e[i] == 1: d += 1
        if d == 0: continue
        s = s * (1 - d / at_risk)
        out_t.append(u); risk.append(at_risk); ev.append(d); surv.append(s)
    return _st_make_df(['time', 'n_risk', 'n_event', 'survival'], {'time': out_t, 'n_risk': risk, 'n_event': ev, 'survival': surv})

def st_haversine_km(lat1, lon1, lat2, lon2):
    rad = math.pi / 180
    d_lat, d_lon = (lat2 - lat1) * rad, (lon2 - lon1) * rad
    a = math.sin(d_lat / 2) ** 2 + math.cos(lat1 * rad) * math.cos(lat2 * rad) * math.sin(d_lon / 2) ** 2
    return 2 * 6371.0088 * math.asin(min(1, math.sqrt(a)))

def st_gc_content(seq):
    gc = n = 0
    for c in seq.upper():
        if c not in 'ACGTU': continue
        n += 1
        if c in ('G', 'C'): gc += 1
    return math.nan if n == 0 else gc / n

def st_reverse_complement(seq):
    mp = {'A': 'T', 'T': 'A', 'G': 'C', 'C': 'G', 'a': 't', 't': 'a', 'g': 'c', 'c': 'g', 'N': 'N', 'n': 'n'}
    return ''.join(mp.get(ch, ch) for ch in reversed(seq))

def st_durbin_watson(m):
    r = _st_need_model(m, 'durbin_watson')['residuals']
    num = den = 0
    for i in range(len(r)):
        den += r[i] * r[i]
        if i > 0: num += (r[i] - r[i - 1]) ** 2
    return num / den

def _st_lag(v, k):
    k = int(k)
    return [v[i - k] if 0 <= i - k < len(v) else None for i in range(len(v))]

STATS_PACKAGES = {
    'stats': ['mean_of', 'median', 'sd', 'variance', 'quantile', 'cor', 'lm', 'predict', 'coef', 'residuals', 't_test', 'chisq_test'],
    'survival': ['km_fit'],
    'clinical': ['t_test', 'chisq_test', 'km_fit'],
    'econometrics': ['lm', 'durbin_watson', 'lag'],
    'spatial': ['haversine_km'],
    'bioinfo': ['gc_content', 'reverse_complement'],
    'graphics': ['ggplot', 'aes', 'geom_point', 'geom_line', 'geom_col', 'geom_bar', 'geom_histogram', 'geom_smooth', 'labs', 'facet_wrap', 'gg_render', 'autoplot'],
    'reports': ['knit', 'interactive_app', 'app_slider', 'app_select'],
}

# ---------------- grammar of graphics ----------------
_ST_PALETTE = ['#1b9e77', '#d95f02', '#7570b3', '#e7298a', '#66a61e', '#e6ab02', '#a6761d', '#666666']

def _st_esc(s):
    return s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;').replace('"', '&quot;')

def _st_f2(x):
    return fmt_num(x, 2)

def _st_nice_ticks(lo, hi):
    span = hi - lo
    if span <= 0:
        span = abs(hi) if abs(hi) > 0 else 1
    raw = span / 5
    mag = 1
    while mag * 10 <= raw: mag *= 10
    while mag > raw: mag /= 10
    norm = raw / mag
    step = (1 if norm < 1.5 else 2 if norm < 3 else 5 if norm < 7 else 10) * mag
    ticks = []
    k = math.ceil(lo / step - 1e-9)
    while k * step <= hi + step * 1e-9 and len(ticks) < 50:
        ticks.append(_st_round_to(k * step, 10)); k += 1
    return ticks

def _st_clone_spec(p):
    ca = _st_class_attr(p)
    if not ca or ca[0] != 'ggplot':
        _st_fail('this needs a plot made with ggplot(df, aes(...))')
    return {'class': 'ggplot', 'data': p['data'], 'aes': p['aes'], 'layers': list(p['layers']), 'labels': dict(p['labels']), 'facet': p['facet']}

def _st_aes_from(args):
    if len(args) == 1 and isinstance(args[0], dict):
        return dict(args[0])
    keys = ['x', 'y', 'color', 'size']
    out = {}
    for i, a in enumerate(args):
        if i < len(keys) and not _st_is_na(a):
            out[keys[i]] = _st_text(a)
    return out

def st_gg_render(spec, width, height):
    df = spec['data']; aes = spec['aes']; layers = spec['layers']
    if len(layers) == 0:
        _st_fail('add a layer first, e.g. |> geom_point()')
    n = _st_nrow(df)
    def col(k):
        return _st_full(_st_eval_in(df, _st_text(aes[k]), None), n) if aes.get(k) else None
    xv = col('x')
    if xv is None:
        _st_fail('aes() needs an x column')
    yv = col('y')
    cv = col('color')
    discrete_x = any(isinstance(v, (str, bool)) for v in xv)
    x_levels = _st_unique_sorted(xv) if discrete_x else []
    c_levels = _st_unique_sorted(cv) if cv else []
    def lv_index(levels, v):
        for i, l in enumerate(levels):
            if _st_same(l, v): return i
        return -1
    def color_of(i):
        return _ST_PALETTE[max(0, lv_index(c_levels, cv[i])) % len(_ST_PALETTE)] if cv else _ST_PALETTE[0]
    panels = []
    if spec['facet']:
        fv = _st_full(_st_eval_in(df, _st_text(spec['facet']), None), n)
        for lv in _st_unique_sorted(fv):
            panels.append({'title': f'{spec["facet"]} = {_st_cell(lv)}', 'rows': [i for i in range(n) if _st_same(fv[i], lv)]})
    else:
        panels.append({'title': '', 'rows': list(range(n))})
    def x_num(i):
        return lv_index(x_levels, xv[i]) + 1 if discrete_x else xv[i]
    def marks_for(rows):
        marks = []
        for L in layers:
            g = _st_text(L['geom'])
            ok = [i for i in rows if not _st_is_na(xv[i]) and (g in ('bar', 'histogram') or (yv and not _st_is_na(yv[i])))]
            if g in ('point', 'line'):
                groups = [[i for i in ok if _st_same(cv[i], lv)] for lv in c_levels] if cv else [ok]
                for grp in groups:
                    pts = [{'x': x_num(i), 'y': yv[i], 'i': i, 'c': color_of(i)} for i in grp]
                    if g == 'line':
                        pts = sorted(pts, key=lambda q: q['x'])
                    marks.append({'kind': g, 'pts': pts})
            elif g in ('col', 'bar'):
                lvls = x_levels if discrete_x else _st_unique_sorted([xv[i] for i in ok])
                pts = []
                for lv in lvls:
                    sel = [i for i in ok if _st_same(xv[i], lv)]
                    h = len(sel)
                    if g == 'col':
                        h = 0
                        for i in sel: h += yv[i]
                    pts.append({'x': lv_index(x_levels, lv) + 1 if discrete_x else lv, 'y': h, 'i': sel[0] if sel else 0, 'c': _ST_PALETTE[0], 'w': 0.8})
                marks.append({'kind': 'rect', 'pts': pts})
            elif g == 'histogram':
                if discrete_x:
                    _st_fail('geom_histogram() needs a numeric x')
                vals = [xv[i] for i in ok]
                bins = max(1, math.floor(L['bins']))
                lo, hi = stat_min(vals, False), stat_max(vals, False)
                bw = (hi - lo) / bins if hi > lo else 1
                counts = [0] * bins
                for v in vals:
                    b = math.floor((v - lo) / bw)
                    if b >= bins: b = bins - 1
                    counts[b] += 1
                marks.append({'kind': 'rect', 'pts': [{'x': lo + (b + 0.5) * bw, 'y': c, 'i': 0, 'c': _ST_PALETTE[0], 'w': bw} for b, c in enumerate(counts)]})
            elif g == 'smooth':
                if discrete_x or not yv:
                    _st_fail('geom_smooth() needs numeric x and y')
                sub = _st_make_df(['x', 'y'], {'x': [xv[i] for i in ok], 'y': [yv[i] for i in ok]})
                if len(ok) < 3: continue
                m = st_lm('y ~ x', sub)
                xs = [xv[i] for i in ok]
                lo, hi = stat_min(xs, False), stat_max(xs, False)
                b = m['coefficients']
                marks.append({'kind': 'smooth', 'pts': [{'x': lo, 'y': b[0] + b[1] * lo, 'i': 0, 'c': '#3366ff'}, {'x': hi, 'y': b[0] + b[1] * hi, 'i': 0, 'c': '#3366ff'}]})
            else:
                _st_fail('unknown geom ' + g)
        return marks
    all_marks = [marks_for(p['rows']) for p in panels]
    xmin, xmax, ymin, ymax = math.inf, -math.inf, math.inf, -math.inf
    for ms in all_marks:
        for m in ms:
            for p in m['pts']:
                hw = p.get('w', 0.8) / 2 if m['kind'] == 'rect' else 0
                if p['x'] - hw < xmin: xmin = p['x'] - hw
                if p['x'] + hw > xmax: xmax = p['x'] + hw
                if p['y'] < ymin: ymin = p['y']
                if p['y'] > ymax: ymax = p['y']
                if m['kind'] == 'rect' and 0 < ymin: ymin = 0
    if math.isinf(xmin):
        xmin, xmax, ymin, ymax = 0, 1, 0, 1
    if discrete_x:
        xmin, xmax = 0.4, len(x_levels) + 0.6
    yt = _st_nice_ticks(ymin, ymax)
    if yt:
        if yt[0] < ymin: ymin = yt[0]
        if yt[-1] > ymax: ymax = yt[-1]
    if ymax == ymin:
        ymax = ymin + 1
    xt = [] if discrete_x else _st_nice_ticks(xmin, xmax)
    labels = spec['labels']
    legend_w = 120 if cv else 0
    top = 40 if labels.get('title') else 16
    cols = min(len(panels), 3)
    prow = math.ceil(len(panels) / cols)
    left, bottom = 56, 46
    pw, ph = (width - left - 16 - legend_w) / cols, (height - top - bottom) / prow
    F = _st_f2
    out = []
    out.append(f'<svg xmlns="http://www.w3.org/2000/svg" width="{F(width)}" height="{F(height)}" viewBox="0 0 {F(width)} {F(height)}" font-family="sans-serif" font-size="11">')
    out.append(f'<rect width="{F(width)}" height="{F(height)}" fill="#ffffff"/>')
    if labels.get('title'):
        out.append(f'<text x="{left}" y="24" font-size="15" font-weight="bold">{_st_esc(_st_text(labels["title"]))}</text>')
    for pi, panel in enumerate(panels):
        ox, oy = left + (pi % cols) * pw, top + (pi // cols) * ph
        iw, ih = pw - 10, ph - (22 if panel['title'] else 8)
        py0 = oy + (18 if panel['title'] else 4)
        sx = lambda x, ox=ox, iw=iw: ox + ((x - xmin) / (xmax - xmin)) * iw
        sy = lambda y, py0=py0, ih=ih: py0 + ih - ((y - ymin) / (ymax - ymin)) * ih
        out.append(f'<rect x="{F(ox)}" y="{F(py0)}" width="{F(iw)}" height="{F(ih)}" fill="#ebebeb"/>')
        if panel['title']:
            out.append(f'<text x="{F(ox + iw / 2)}" y="{F(oy + 13)}" text-anchor="middle">{_st_esc(panel["title"])}</text>')
        for t in yt:
            out.append(f'<line x1="{F(ox)}" x2="{F(ox + iw)}" y1="{F(sy(t))}" y2="{F(sy(t))}" stroke="#ffffff"/>')
        for t in xt:
            out.append(f'<line x1="{F(sx(t))}" x2="{F(sx(t))}" y1="{F(py0)}" y2="{F(py0 + ih)}" stroke="#ffffff"/>')
        if pi % cols == 0:
            for t in yt:
                out.append(f'<text x="{F(ox - 4)}" y="{F(sy(t) + 4)}" text-anchor="end">{_st_esc(fmt_num(t, 4))}</text>')
        if pi // cols == prow - 1 or pi + cols >= len(panels):
            if discrete_x:
                for k, lv in enumerate(x_levels):
                    out.append(f'<text x="{F(sx(k + 1))}" y="{F(py0 + ih + 14)}" text-anchor="middle">{_st_esc(_st_cell(lv))}</text>')
            else:
                for t in xt:
                    out.append(f'<text x="{F(sx(t))}" y="{F(py0 + ih + 14)}" text-anchor="middle">{_st_esc(fmt_num(t, 4))}</text>')
        for m in all_marks[pi]:
            if m['kind'] == 'point':
                for p in m['pts']:
                    out.append(f'<circle cx="{F(sx(p["x"]))}" cy="{F(sy(p["y"]))}" r="3" fill="{p["c"]}"/>')
            elif m['kind'] in ('line', 'smooth'):
                if len(m['pts']) < 2: continue
                d = ' '.join(f'{"L" if k else "M"}{F(sx(p["x"]))},{F(sy(p["y"]))}' for k, p in enumerate(m['pts']))
                out.append(f'<path d="{d}" fill="none" stroke="{m["pts"][0]["c"]}" stroke-width="{2 if m["kind"] == "smooth" else 1.5}"/>')
            elif m['kind'] == 'rect':
                for p in m['pts']:
                    w = p.get('w', 0.8)
                    x0, x1 = sx(p['x'] - w / 2), sx(p['x'] + w / 2)
                    y0, y1 = sy(max(p['y'], 0)), sy(min(p['y'], 0))
                    out.append(f'<rect x="{F(x0)}" y="{F(y0)}" width="{F(x1 - x0)}" height="{F(y1 - y0)}" fill="{p["c"]}" stroke="#ffffff"/>')
    xl = labels['x'] if 'x' in labels else aes.get('x')
    yl = labels['y'] if 'y' in labels else aes.get('y', 'count')
    out.append(f'<text x="{F(left + (width - left - legend_w) / 2)}" y="{F(height - 8)}" text-anchor="middle">{_st_esc(_st_text(xl))}</text>')
    out.append(f'<text transform="translate(14,{F(top + (height - top - bottom) / 2)}) rotate(-90)" text-anchor="middle">{_st_esc(_st_text(yl))}</text>')
    if cv:
        lx = width - legend_w + 10
        out.append(f'<text x="{F(lx)}" y="{F(top + 10)}" font-weight="bold">{_st_esc(_st_text(labels["color"] if "color" in labels else aes.get("color")))}</text>')
        for k, lv in enumerate(c_levels):
            out.append(f'<rect x="{F(lx)}" y="{F(top + 18 + k * 16)}" width="10" height="10" fill="{_ST_PALETTE[k % len(_ST_PALETTE)]}"/>')
            out.append(f'<text x="{F(lx + 16)}" y="{F(top + 27 + k * 16)}">{_st_esc(_st_cell(lv))}</text>')
    out.append('</svg>')
    return '\n'.join(out)

# ---------------- literate programming & interactive apps ----------------
def _st_inline_md(s):
    t = _st_esc(s)
    t = re.sub(r'\*\*([^*]+)\*\*', r'<strong>\1</strong>', t)
    t = re.sub(r'\*([^*]+)\*', r'<em>\1</em>', t)
    t = re.sub(r'\$([^$]+)\$', r'<span class="math">\1</span>', t)
    t = re.sub(r'`([^`]+)`', r'<code>\1</code>', t)
    return t

def _st_run_source(source):
    lines = []
    try:
        execute(source, lambda s: lines.append(s))
        ok, err = True, ''
    except SdevError as e:
        ok, err = False, str(e)
    except Exception as e:
        ok, err = False, str(e)
    flat = '\n'.join(lines).split('\n')
    if flat and flat[-1] == '':
        flat.pop()
    return ok, flat, err

def st_knit(md):
    lines = md.replace('\r\n', '\n').split('\n')
    html = ['<article class="sdev-knit">']
    state = {'code': '', 'printed': 0}
    para, lst = [], []
    def inline_eval(text):
        parts = re.split(r'`sdev ([^`]+)`', text)
        out = ''
        for k, part in enumerate(parts):
            if k % 2 == 0:
                out += _st_inline_md(part); continue
            ok, got, err = _st_run_source(state['code'] + '\nspeak(' + part + ')')
            out += '<code class="value">' + _st_esc((got[-1] if got else '') if ok else 'error: ' + err) + '</code>'
        return out
    def flush():
        nonlocal para, lst
        if para:
            html.append('<p>' + ' '.join(inline_eval(p) for p in para) + '</p>'); para = []
        if lst:
            html.append('<ul>' + ''.join('<li>' + inline_eval(l) + '</li>' for l in lst) + '</ul>'); lst = []
    i = 0
    while i < len(lines):
        ln = lines[i]
        if re.match(r'^```\s*sdev\s*$', ln.strip()):
            flush()
            chunk = []
            i += 1
            while i < len(lines) and lines[i].strip() != '```':
                chunk.append(lines[i]); i += 1
            src = '\n'.join(chunk)
            html.append('<pre class="code"><code>' + _st_esc(src) + '</code></pre>')
            ok, got, err = _st_run_source(state['code'] + '\n' + src)
            fresh = got[state['printed']:]
            if ok:
                state['code'] += '\n' + src; state['printed'] = len(got)
            text = []
            def flush_text():
                if text:
                    html.append('<pre class="output">' + _st_esc('\n'.join(text)) + '</pre>')
                    del text[:]
            k = 0
            while k < len(fresh):
                if fresh[k].startswith('<svg'):
                    flush_text()
                    svg = []
                    while k < len(fresh):
                        svg.append(fresh[k])
                        if fresh[k].startswith('</svg>'):
                            k += 1; break
                        k += 1
                    html.append('<figure>' + '\n'.join(svg) + '</figure>')
                    continue
                text.append(fresh[k]); k += 1
            flush_text()
            if not ok:
                html.append('<pre class="error">' + _st_esc(err) + '</pre>')
            i += 1
            continue
        h = re.match(r'^(#{1,6})\s+(.*)$', ln)
        if h:
            flush()
            html.append(f'<h{len(h.group(1))}>{inline_eval(h.group(2))}</h{len(h.group(1))}>')
            i += 1; continue
        li = re.match(r'^\s*[-*]\s+(.*)$', ln)
        if li:
            if para:
                p = para; para = []
                html.append('<p>' + ' '.join(inline_eval(x) for x in p) + '</p>')
            lst.append(li.group(1)); i += 1; continue
        if re.match(r'^\$\$.*\$\$$', ln.strip()):
            flush()
            html.append('<div class="math display">' + _st_esc(ln.strip()[2:-2]) + '</div>')
            i += 1; continue
        if ln.strip() == '':
            flush(); i += 1; continue
        if lst:
            flush()
        para.append(ln.strip())
        i += 1
    flush()
    html.append('</article>')
    return '\n'.join(html)

def st_app_slider(label, mn, mx, step):
    if step <= 0:
        _st_fail('app_slider() step must be positive')
    values = [_st_round_to(v, 10) for v in _st_seq_by(mn, mx, step)]
    if len(values) > 201:
        _st_fail('app_slider() allows at most 201 positions')
    return {'class': 'app_input', 'kind': 'slider', 'label': label, 'values': values}

def st_app_select(label, options):
    if len(options) == 0 or len(options) > 201:
        _st_fail('app_select() needs 1 to 201 options')
    return {'class': 'app_input', 'kind': 'select', 'label': label, 'values': list(options)}

def st_interactive_app(title, inp, render, call):
    ca = _st_class_attr(inp)
    if not ca or ca[0] != 'app_input':
        _st_fail('interactive_app() needs an input from app_slider() or app_select()')
    values = inp['values']
    views = []
    for v in values:
        r = call(render, [v])
        views.append(r if isinstance(r, str) else _st_cell(r))
    out = ['<!DOCTYPE html>', '<html><head><meta charset="utf-8"><title>' + _st_esc(title) + '</title>',
           '<style>body{font-family:sans-serif;margin:24px}label{display:block;margin:12px 0}.view{display:none}.view.on{display:block}</style></head><body>',
           '<h1>' + _st_esc(title) + '</h1>']
    mid = (len(values) - 1) // 2
    if inp['kind'] == 'slider':
        out.append(f'<label>{_st_esc(_st_text(inp["label"]))}: <output id="val">{_st_esc(_st_cell(values[mid]))}</output><br><input id="ctl" type="range" min="0" max="{len(values) - 1}" step="1" value="{mid}"></label>')
    else:
        out.append(f'<label>{_st_esc(_st_text(inp["label"]))} <select id="ctl">' + ''.join(f'<option value="{k}"{" selected" if k == mid else ""}>{_st_esc(_st_cell(v))}</option>' for k, v in enumerate(values)) + '</select></label>')
    for k, v in enumerate(views):
        out.append(f'<div class="view{" on" if k == mid else ""}" data-k="{k}">' + (v if v.startswith('<') else '<pre>' + _st_esc(v) + '</pre>') + '</div>')
    out.append('<script>(function(){var c=document.getElementById("ctl"),o=document.getElementById("val"),vs=document.querySelectorAll(".view"),labels=' +
               json.dumps([_st_cell(v) for v in values], ensure_ascii=False, separators=(',', ':')) +
               ';function show(){var k=+c.value;for(var i=0;i<vs.length;i++)vs[i].className="view"+(i===k?" on":"");if(o)o.textContent=labels[k];}c.addEventListener("input",show);c.addEventListener("change",show);})();</script>')
    out.append('</body></html>')
    return '\n'.join(out)

# ---------------- object systems ----------------
_ST_BASE_TYPES = ['numeric', 'character', 'logical', 'list', 'tome', 'function', 'NULL', 'any']

def _st_class_of(x):
    c = _st_class_attr(x)
    if c: return c
    if _st_is_na(x): return ['numeric'] if isinstance(x, float) else ['NULL']
    if isinstance(x, bool): return ['logical']
    if _st_is_num(x): return ['numeric']
    if isinstance(x, str): return ['character']
    if _st_is_fn(x): return ['function']
    if isinstance(x, list):
        vals = [v for v in x if not _st_is_na(v)]
        if vals and all(_st_is_num(v) for v in vals): return ['numeric']
        if vals and all(isinstance(v, str) for v in vals): return ['character']
        if vals and all(isinstance(v, bool) for v in vals): return ['logical']
        return ['list']
    return ['tome']

def _st_type_matches(t, v):
    if t == 'any': return True
    if _st_is_na(v): return True
    c = _st_class_of(v)
    if t == 'numeric': return _st_is_num(v) or c[0] == 'numeric'
    if t == 'character': return isinstance(v, str) or c[0] == 'character'
    if t == 'logical': return isinstance(v, bool) or c[0] == 'logical'
    if t == 'list': return isinstance(v, list)
    return t in c

STATS_BUILTIN_NAMES = []

def _register_stats(builtins, interp, web_state):
    methods = {}
    class_defs = {}
    def call_fn(fn, args):
        return interp._call_function(fn, list(args), 0)

    def define(name, mn, mx, impl):
        if name not in STATS_BUILTIN_NAMES:
            STATS_BUILTIN_NAMES.append(name)
        def call(args, line=0):
            args = list(args)
            if len(args) < mn or (mx >= 0 and len(args) > mx):
                want = f'{mn}' if mn == mx else (f'at least {mn}' if mx < 0 else f'{mn} to {mx}')
                raise SdevError(f'{name}() takes {want} argument{"" if want == "1" else "s"}, got {len(args)}', line)
            try:
                return impl(args, line)
            except SdevError:
                raise
            except _StatsError as e:
                raise SdevError(f'{name}(): {e}', line)
            except (ArithmeticError, ValueError, TypeError, KeyError, IndexError) as e:
                raise SdevError(f'{name}(): {e}', line)
        builtins[name] = SdevBuiltin(name, call, 0, -1)

    def s_(v, who):
        if not isinstance(v, str): _st_fail(f'{who} must be text')
        return v
    def n_(v, who):
        if not _st_is_num(v): _st_fail(f'{who} must be a number')
        return v
    def l_(v, who):
        if not isinstance(v, list) and not _st_is_factor(v): _st_fail(f'{who} must be a list')
        return _st_as_vec(v)
    def env_(a, k):
        return a[k] if len(a) > k and isinstance(a[k], dict) else None
    def na_rm(a, k):
        return len(a) > k and bool(a[k]) and a[k] is not None

    def vec_or(v, f):
        return [f(x) for x in v] if isinstance(v, list) else f(v)

    # missing values
    define('na', 0, 0, lambda a, l: None)
    define('nan', 0, 0, lambda a, l: math.nan)
    define('inf', 0, 0, lambda a, l: math.inf)
    define('is_na', 1, 1, lambda a, l: vec_or(a[0], _st_is_na))
    define('is_nan', 1, 1, lambda a, l: vec_or(a[0], lambda x: isinstance(x, float) and math.isnan(x)))
    define('is_inf', 1, 1, lambda a, l: vec_or(a[0], lambda x: _st_is_num(x) and math.isinf(x)))
    define('na_omit', 1, 1, lambda a, l: [x for x in l_(a[0], 'na_omit()') if not _st_is_na(x)])
    define('fmt_num', 1, 2, lambda a, l: fmt_num(a[0], n_(a[1], 'digits') if len(a) > 1 else 4))

    # vectorized arithmetic with recycling
    for name, op in (('v_add', '+'), ('v_sub', '-'), ('v_mul', '*'), ('v_div', '/'), ('v_pow', '^'), ('v_mod', '%')):
        define(name, 2, 2, lambda a, l, op=op: _st_recycle(a[0], a[1], lambda x, y: _st_arith(op, x, y)))
    define('v_cmp', 3, 3, lambda a, l: _st_recycle(a[0], a[2], lambda x, y: _st_compare(s_(a[1], 'the operator'), x, y)))
    define('v_and', 2, 2, lambda a, l: _st_recycle(a[0], a[1], lambda x, y: _st_logic('and', x, y)))
    define('v_or', 2, 2, lambda a, l: _st_recycle(a[0], a[1], lambda x, y: _st_logic('or', x, y)))
    define('v_math', 2, 2, lambda a, l: _st_apply_math(s_(a[0], 'the function name'), a[1]))
    define('v_round', 1, 2, lambda a, l: vec_or(a[0], lambda x: _st_round_to(x, n_(a[1], 'digits') if len(a) > 1 else 0)))
    def _v_map(a, l):
        if not _st_is_fn(a[1]): _st_fail('v_map() needs a function')
        return [None if _st_is_na(x) else call_fn(a[1], [x]) for x in l_(a[0], 'v_map()')]
    define('v_map', 2, 2, _v_map)
    def _v_eval(a, l):
        vs = a[1]
        if not isinstance(vs, dict): _st_fail('v_eval() needs a tome of named values')
        names = list(vs.keys())
        empty = _st_make_df([], {})
        return _st_eval(_st_parse(s_(a[0], 'the expression')), {'df': empty, 'env': vs, 'n': len(_st_as_vec(vs[names[0]])) if names else 1})
    define('v_eval', 2, 3, _v_eval)
    define('rep', 2, 2, lambda a, l: _st_rep(a[0], n_(a[1], 'times')))
    define('seq_by', 3, 3, lambda a, l: _st_seq_by(n_(a[0], 'from'), n_(a[1], 'to'), n_(a[2], 'by')))
    define('cumsum', 1, 1, lambda a, l: _st_cumsum(l_(a[0], 'cumsum()')))
    define('which', 1, 1, lambda a, l: [i + 1 for i, x in enumerate(l_(a[0], 'which()')) if x is True])
    define('order_of', 1, 2, lambda a, l: [i + 1 for i in _st_order(l_(a[0], 'order_of()'), na_rm(a, 1))])

    # summary statistics
    define('mean_of', 1, 2, lambda a, l: stat_mean(l_(a[0], 'mean_of()'), na_rm(a, 1)))
    define('sum_of', 1, 2, lambda a, l: stat_sum(l_(a[0], 'sum_of()'), na_rm(a, 1)))
    define('median', 1, 2, lambda a, l: stat_median(l_(a[0], 'median()'), na_rm(a, 1)))
    define('variance', 1, 2, lambda a, l: stat_var(l_(a[0], 'variance()'), na_rm(a, 1)))
    define('sd', 1, 2, lambda a, l: stat_sd(l_(a[0], 'sd()'), na_rm(a, 1)))
    def _quantile(a, l):
        v = l_(a[0], 'quantile()')
        if isinstance(a[1], list):
            return [stat_quantile(v, n_(p, 'probability'), na_rm(a, 2)) for p in a[1]]
        return stat_quantile(v, n_(a[1], 'probability'), na_rm(a, 2))
    define('quantile', 2, 3, _quantile)
    define('cor', 2, 2, lambda a, l: stat_cor(l_(a[0], 'cor()'), l_(a[1], 'cor()')))
    def _tabulate(a, l):
        if not (isinstance(a[0], list) or _st_is_factor(a[0])): _st_fail('tabulate() needs a list or factor')
        return _st_tabulate(a[0])
    define('tabulate', 1, 1, _tabulate)

    # factor
    define('factor', 1, 2, lambda a, l: st_factor(l_(a[0], 'factor()'), l_(a[1], 'levels') if len(a) > 1 else None))
    def _levels(a, l):
        if not _st_is_factor(a[0]): _st_fail('levels() needs a factor')
        return list(a[0]['levels'])
    define('levels', 1, 1, _levels)
    define('as_values', 1, 1, lambda a, l: _st_factor_values(a[0]) if _st_is_factor(a[0]) else list(l_(a[0], 'as_values()')))

    # data frames
    define('data_frame', 1, 1, lambda a, l: st_data_frame(a[0]))
    define('read_csv_text', 1, 1, lambda a, l: st_read_csv_text(s_(a[0], 'the CSV')))
    def _nrow(a, l):
        if _st_is_df(a[0]): return _st_nrow(a[0])
        if isinstance(a[0], list): return len(a[0])
        _st_fail('nrow() needs a data frame or matrix')
    define('nrow', 1, 1, _nrow)
    define('ncol', 1, 1, lambda a, l: len(a[0]['names']) if _st_is_df(a[0]) else len(_st_need_mat(a[0], 'ncol')[0]))
    define('col_names', 1, 1, lambda a, l: list(_st_need_df(a[0], 'col_names')['names']))
    define('col', 2, 2, lambda a, l: list(_st_column(_st_need_df(a[0], 'col'), s_(a[1], 'the column name'))))
    def _row_at(a, l):
        df = _st_need_df(a[0], 'row_at'); i = n_(a[1], 'row')
        if i < 1 or i > _st_nrow(df): _st_fail(f'row {_st_text(i)} is outside 1..{_st_nrow(df)}')
        return _st_row(df, int(i) - 1)
    define('row_at', 2, 2, _row_at)
    define('df_rows', 1, 1, lambda a, l: [_st_row(_st_need_df(a[0], 'df_rows'), i) for i in range(_st_nrow(a[0]))])
    def _df_head(a, l):
        df = _st_need_df(a[0], 'df_head'); k = n_(a[1], 'n') if len(a) > 1 else 6
        return _st_take(df, list(range(min(int(k), _st_nrow(df)))))
    define('df_head', 1, 2, _df_head)
    define('df_text', 1, 2, lambda a, l: df_to_text(_st_need_df(a[0], 'df_text'), n_(a[1], 'max rows') if len(a) > 1 else 20))
    def _df_filter(a, l):
        df = _st_need_df(a[0], 'df_filter')
        mask = _st_row_mask(df, a[1], call_fn, env_(a, 2))
        return _st_take(df, [i for i, m in enumerate(mask) if m is True])
    define('df_filter', 2, 3, _df_filter)
    def _split_cols(v, who):
        if isinstance(v, list): return [_st_text(x) for x in v]
        return [s.strip() for s in s_(v, who).split(',') if s.strip()]
    def _df_select(a, l):
        df = _st_need_df(a[0], 'df_select')
        want = _split_cols(a[1], 'the columns')
        drop = [w[1:] for w in want if w.startswith('-')]
        keep = [k for k in df['names'] if k not in drop] if drop else want
        cols = {k: list(_st_column(df, k)) for k in keep}
        return _st_make_df(keep, cols)
    define('df_select', 2, 2, _df_select)
    def _df_mutate(a, l):
        df = _st_need_df(a[0], 'df_mutate')
        name = s_(a[1], 'the new column name')
        n = _st_nrow(df)
        if _st_is_fn(a[2]):
            v = [call_fn(a[2], [_st_row(df, i)]) for i in range(n)]
        elif isinstance(a[2], str):
            if df.get('groups'):
                v = [None] * n
                for rows in _st_group_keys(df)['groups']:
                    sub = _st_take(df, rows)
                    gv = _st_full(_st_eval_in(sub, a[2], env_(a, 3)), len(rows))
                    for k, r in enumerate(rows): v[r] = gv[k]
            else:
                v = _st_full(_st_eval_in(df, a[2], env_(a, 3)), n)
        else:
            v = _st_full(a[2], n)
        names = list(df['names']) if name in df['names'] else df['names'] + [name]
        cols = dict(df['columns']); cols[name] = v
        return _st_make_df(names, cols, df.get('groups'))
    define('df_mutate', 3, 4, _df_mutate)
    def _df_arrange(a, l):
        df = _st_need_df(a[0], 'df_arrange')
        key = s_(a[1], 'the column')
        desc = key.startswith('-') or na_rm(a, 2)
        v = _st_full(_st_eval_in(df, key[1:] if key.startswith('-') else key, None), _st_nrow(df))
        return _st_take(df, _st_order(v, desc))
    define('df_arrange', 2, 3, _df_arrange)
    def _df_group_by(a, l):
        df = _st_need_df(a[0], 'df_group_by')
        by = _split_cols(a[1], 'the columns')
        for b in by: _st_column(df, b)
        return _st_make_df(df['names'], dict(df['columns']), by)
    define('df_group_by', 2, 2, _df_group_by)
    define('df_ungroup', 1, 1, lambda a, l: _st_make_df(_st_need_df(a[0], 'df_ungroup')['names'], dict(a[0]['columns'])))
    def _df_summarise(a, l):
        if not isinstance(a[1], dict): _st_fail('df_summarise() needs a tome like :: "avg": "mean(x)" ;;')
        return _st_summarise(_st_need_df(a[0], 'df_summarise'), a[1], env_(a, 2), call_fn)
    define('df_summarise', 2, 3, _df_summarise)
    define('with_df', 2, 3, lambda a, l: _st_eval_in(_st_need_df(a[0], 'with_df'), s_(a[1], 'the expression'), env_(a, 2)))
    def _bind_rows(a, l):
        x, y = _st_need_df(a[0], 'df_bind_rows'), _st_need_df(a[1], 'df_bind_rows')
        names = list(x['names'])
        for k in y['names']:
            if k not in names: names.append(k)
        cols = {}
        for k in names:
            cx = x['columns'][k] if k in x['names'] else [None] * _st_nrow(x)
            cy = y['columns'][k] if k in y['names'] else [None] * _st_nrow(y)
            cols[k] = list(cx) + list(cy)
        return _st_make_df(names, cols)
    define('df_bind_rows', 2, 2, _bind_rows)

    # matrices & arrays
    define('mat_new', 3, 4, lambda a, l: _st_mat_new(l_(a[0], 'mat_new() data'), n_(a[1], 'nrow'), n_(a[2], 'ncol'), na_rm(a, 3)))
    define('mat_mul', 2, 2, lambda a, l: _st_mat_mul(_st_need_mat(a[0], 'mat_mul'), _st_need_mat(a[1], 'mat_mul')))
    define('mat_t', 1, 1, lambda a, l: _st_mat_t(_st_need_mat(a[0], 'mat_t')))
    define('mat_inv', 1, 1, lambda a, l: _st_mat_inv(_st_need_mat(a[0], 'mat_inv')))
    define('mat_solve', 2, 2, lambda a, l: [r[0] for r in _st_mat_mul(_st_mat_inv(_st_need_mat(a[0], 'mat_solve')), [[v] for v in l_(a[1], 'mat_solve() right side')])])
    define('array_new', 2, 2, lambda a, l: _st_array_new(l_(a[0], 'array_new() data'), [n_(d, 'a dimension') for d in l_(a[1], 'dims')]))
    def _need_arr(v, who):
        ca = _st_class_attr(v)
        if not ca or ca[0] != 'array': _st_fail(f'{who}() needs an array')
        return v
    define('array_get', 2, 2, lambda a, l: _need_arr(a[0], 'array_get')['data'][_st_array_index(a[0], [n_(i, 'an index') for i in l_(a[1], 'index')])])
    def _array_set(a, l):
        arr = _need_arr(a[0], 'array_set')
        arr['data'][_st_array_index(arr, [n_(i, 'an index') for i in l_(a[1], 'index')])] = a[2]
        return arr
    define('array_set', 3, 3, _array_set)
    define('array_dim', 1, 1, lambda a, l: list(_need_arr(a[0], 'array_dim')['dim']))

    # models
    define('lm', 2, 2, lambda a, l: st_lm(s_(a[0], 'the formula'), _st_need_df(a[1], 'lm')))
    def _model_matrix(a, l):
        d = _st_design(s_(a[0], 'the formula'), _st_need_df(a[1], 'model_matrix'), None, False)
        cols = {nm: [r[j] for r in d['X']] for j, nm in enumerate(d['names'])}
        return _st_make_df(d['names'], cols)
    define('model_matrix', 2, 2, _model_matrix)
    def _formula_terms(a, l):
        f = s_(a[0], 'the formula'); t = f.find('~')
        df = _st_need_df(a[1], 'formula_terms') if len(a) > 1 else _st_make_df([], {})
        terms, intercept = st_formula_terms(f[t + 1:] if t >= 0 else f, df, f[:t].strip() if t >= 0 else '')
        return {'response': f[:t].strip() if t >= 0 else None, 'terms': terms, 'intercept': intercept}
    define('formula_terms', 1, 2, _formula_terms)
    define('predict', 2, 2, lambda a, l: st_predict(_st_need_model(a[0], 'predict'), _st_need_df(a[1], 'predict')))
    def _coef(a, l):
        m = _st_need_model(a[0], 'coef')
        return {nm: m['coefficients'][j] for j, nm in enumerate(m['coef_names'])}
    define('coef', 1, 1, _coef)
    define('residuals', 1, 1, lambda a, l: list(_st_need_model(a[0], 'residuals')['residuals']))
    define('fitted_values', 1, 1, lambda a, l: list(_st_need_model(a[0], 'fitted_values')['fitted']))
    define('t_test', 1, 3, lambda a, l: st_t_test(l_(a[0], 't_test()'), l_(a[1], 't_test()') if len(a) > 1 and not _st_is_na(a[1]) else None, n_(a[2], 'mu') if len(a) > 2 else 0))
    define('chisq_test', 1, 1, lambda a, l: st_chisq_test(a[0]))

    # domain packages
    define('km_fit', 2, 2, lambda a, l: st_km_fit(l_(a[0], 'times'), l_(a[1], 'events')))
    define('haversine_km', 4, 4, lambda a, l: st_haversine_km(n_(a[0], 'lat1'), n_(a[1], 'lon1'), n_(a[2], 'lat2'), n_(a[3], 'lon2')))
    define('gc_content', 1, 1, lambda a, l: st_gc_content(s_(a[0], 'the sequence')))
    define('reverse_complement', 1, 1, lambda a, l: st_reverse_complement(s_(a[0], 'the sequence')))
    define('durbin_watson', 1, 1, lambda a, l: st_durbin_watson(a[0]))
    define('lag', 1, 2, lambda a, l: _st_lag(l_(a[0], 'lag()'), n_(a[1], 'k') if len(a) > 1 else 1))
    def _library(a, l):
        name = s_(a[0], 'the package name')
        if name not in STATS_PACKAGES:
            _st_fail(f'no package "{name}". Built-in packages: {", ".join(STATS_PACKAGES.keys())}. CRAN packages cannot be installed; share your own with @user/lib.')
        return list(STATS_PACKAGES[name])
    define('library', 1, 1, _library)
    define('installed_packages', 0, 0, lambda a, l: list(STATS_PACKAGES.keys()))

    # S3 generics
    def _class_of(a, l):
        c = _st_class_of(a[0])
        return c[0] if len(c) == 1 else c
    define('class_of', 1, 1, _class_of)
    def _set_class(a, l):
        if not isinstance(a[0], dict): _st_fail('set_class() needs a tome')
        c = [_st_text(x) for x in a[1]] if isinstance(a[1], list) else s_(a[1], 'the class')
        out = dict(a[0]); out['class'] = c
        return out
    define('set_class', 2, 2, _set_class)
    define('inherits', 2, 2, lambda a, l: s_(a[1], 'the class') in _st_class_of(a[0]))
    def _def_method(a, l):
        g, c = s_(a[0], 'the generic'), s_(a[1], 'the class')
        if not _st_is_fn(a[2]): _st_fail('def_method() needs a function')
        methods.setdefault(g, {})[c] = a[2]
        return None
    define('def_method', 3, 3, _def_method)
    def builtin_summary(x):
        c = _st_class_of(x)[0]
        if c == 'lm': return _st_lm_summary(x)
        if c == 'data.frame': return _st_df_summary(x)
        if c == 'factor': return _st_factor_summary(x)
        if c == 'htest': return _st_htest_text(x)
        if c in ('numeric', 'logical'): return _st_numeric_summary(_st_as_vec(x))
        if c == 'character': return _st_df_summary(_st_make_df(['value'], {'value': _st_as_vec(x)}))
        _st_fail(f'no summary() method for class "{c}" (add one with def_method("summary", "{c}", fn))')
    def dispatch(generic, args, fallback):
        table = methods.get(generic, {})
        for c in _st_class_of(args[0]) + ['default']:
            if c in table:
                return call_fn(table[c], args)
        if fallback:
            return fallback(args[0], args[1:])
        _st_fail(f'no method for {generic}() on class "{"/".join(_st_class_of(args[0]))}"')
    define('use_method', 2, -1, lambda a, l: dispatch(s_(a[0], 'the generic'), a[1:], None))
    define('summary', 1, -1, lambda a, l: dispatch('summary', a, lambda x, rest: builtin_summary(x)))
    def describe_default(x, rest):
        c = _st_class_of(x)[0]
        if c == 'data.frame': return df_to_text(x, 20)
        if c == 'factor': return 'factor: ' + ' '.join(_st_cell(v) for v in _st_factor_values(x)) + '\nlevels: ' + ' '.join(_st_cell(v) for v in x['levels'])
        if c == 'lm': return f'lm({x["formula"]})\n' + ','.join(x['coef_names']) + '\n' + ' '.join(fmt_num(v, 4) for v in x['coefficients'])
        if c == 'htest': return _st_htest_text(x)
        if isinstance(x, list): return ' '.join(_st_cell(v) for v in x)
        return _st_cell(x)
    define('describe', 1, -1, lambda a, l: dispatch('describe', a, describe_default))

    # S4-style formal classes
    def _set_class_def(a, l):
        name = s_(a[0], 'the class name')
        if not isinstance(a[1], dict):
            _st_fail('set_class_def() needs a tome of slots, e.g. :: "name": "character", "age": "numeric" ;;')
        for k, t in a[1].items():
            t = _st_text(t)
            if t not in _ST_BASE_TYPES and t not in class_defs:
                _st_fail(f'slot "{k}" has unknown type "{t}"')
        if len(a) > 2 and not _st_is_fn(a[2]):
            _st_fail('the validity check must be a function')
        class_defs[name] = {'slots': a[1], 'validity': a[2] if len(a) > 2 else None}
        return name
    define('set_class_def', 2, 3, _set_class_def)
    def _new_object(a, l):
        name = s_(a[0], 'the class name')
        d = class_defs.get(name)
        if d is None: _st_fail(f'no class "{name}" (define it with set_class_def)')
        if not isinstance(a[1], dict): _st_fail('new_object() needs a tome of slot values')
        slots = d['slots']
        obj = {'class': name}
        for k in a[1].keys():
            if k not in slots: _st_fail(f'class "{name}" has no slot "{k}"')
        for k in slots.keys():
            t = _st_text(slots[k])
            v = a[1].get(k)
            if not _st_type_matches(t, v):
                _st_fail(f'slot "{k}" must be {t}, got {"/".join(_st_class_of(v))}')
            obj[k] = v
        if d['validity'] is not None:
            r = call_fn(d['validity'], [obj])
            if r is not True and r is not None:
                _st_fail(f'invalid {name}: {r if isinstance(r, str) else "validity check failed"}')
        return obj
    define('new_object', 2, 2, _new_object)
    def _validate(a, l):
        ca = _st_class_attr(a[0])
        d = class_defs.get(ca[0]) if ca else None
        if d is None: _st_fail('validate_object() needs an object made with new_object')
        for k, t in d['slots'].items():
            if not _st_type_matches(_st_text(t), a[0].get(k)):
                return f'slot "{k}" must be {_st_text(t)}'
        if d['validity'] is not None:
            r = call_fn(d['validity'], [a[0]])
            if r is not True and r is not None:
                return r if isinstance(r, str) else 'validity check failed'
        return True
    define('validate_object', 1, 1, _validate)

    # R6-style reference classes
    def _r6_class(a, l):
        name = s_(a[0], 'the class name')
        if not isinstance(a[1], dict) or not isinstance(a[2], dict):
            _st_fail('r6_class(name, fields, methods) needs two tomes')
        for k, v in a[2].items():
            if not _st_is_fn(v): _st_fail(f'method "{k}" must be a function')
        return {'class': 'R6ClassGenerator', 'name': name, 'fields': a[1], 'methods': a[2]}
    define('r6_class', 3, 3, _r6_class)
    def _r6_new(a, l):
        g = a[0]
        ca = _st_class_attr(g)
        if not ca or ca[0] != 'R6ClassGenerator': _st_fail('r6_new() needs a generator made with r6_class')
        obj = {'class': [_st_text(g['name']), 'R6']}
        def copy(v):
            if isinstance(v, list): return [copy(x) for x in v]
            if isinstance(v, dict): return dict(v)
            return v
        for k, v in g['fields'].items():
            obj[k] = copy(v)
        for k, m in g['methods'].items():
            obj[k] = SdevBuiltin(k, lambda args, line=0, m=m: interp._call_function(m, [obj] + list(args), line), 0, -1)
        if 'initialize' in obj:
            interp._call_function(obj['initialize'], list(a[1:]), 0)
        return obj
    define('r6_new', 1, -1, _r6_new)

    # grammar of graphics
    define('aes', 1, 4, lambda a, l: _st_aes_from(a))
    def _ggplot(a, l):
        df = _st_need_df(a[0], 'ggplot')
        if not isinstance(a[1], dict): _st_fail('ggplot() needs aes(...)')
        return {'class': 'ggplot', 'data': df, 'aes': dict(a[1]), 'layers': [], 'labels': {}, 'facet': None}
    define('ggplot', 2, 2, _ggplot)
    def layer(name, extra):
        def impl(a, l):
            s = _st_clone_spec(a[0])
            lay = extra(a); lay['geom'] = name[5:]
            s['layers'].append(lay)
            return s
        define(name, 1, 3, impl)
    layer('geom_point', lambda a: {})
    layer('geom_line', lambda a: {})
    layer('geom_col', lambda a: {})
    layer('geom_bar', lambda a: {})
    layer('geom_histogram', lambda a: {'bins': n_(a[1], 'bins') if len(a) > 1 else 10})
    layer('geom_smooth', lambda a: {})
    def _labs(a, l):
        s = _st_clone_spec(a[0]); lb = s['labels']
        if not _st_is_na(a[1]): lb['title'] = a[1]
        if len(a) > 2 and not _st_is_na(a[2]): lb['x'] = a[2]
        if len(a) > 3 and not _st_is_na(a[3]): lb['y'] = a[3]
        return s
    define('labs', 2, 4, _labs)
    def _facet(a, l):
        s = _st_clone_spec(a[0]); s['facet'] = s_(a[1], 'the facet column')
        return s
    define('facet_wrap', 2, 2, _facet)
    define('gg_render', 1, 3, lambda a, l: st_gg_render(_st_clone_spec(a[0]), n_(a[1], 'width') if len(a) > 1 else 640, n_(a[2], 'height') if len(a) > 2 else 400))
    def autoplot_default(x, rest):
        c = _st_class_of(x)[0]
        if c == 'lm':
            df = _st_make_df(['fitted', 'residuals'], {'fitted': list(x['fitted']), 'residuals': list(x['residuals'])})
            return st_gg_render({'class': 'ggplot', 'data': df, 'aes': {'x': 'fitted', 'y': 'residuals'}, 'layers': [{'geom': 'point'}], 'labels': {'title': 'Residuals vs Fitted'}, 'facet': None}, 640, 400)
        if c == 'numeric':
            df = _st_make_df(['x'], {'x': _st_as_vec(x)})
            return st_gg_render({'class': 'ggplot', 'data': df, 'aes': {'x': 'x'}, 'layers': [{'geom': 'histogram', 'bins': 10}], 'labels': {}, 'facet': None}, 640, 400)
        if c == 'data.frame':
            nums = [k for k in x['names'] if all(_st_is_na(v) or _st_is_num(v) for v in x['columns'][k])]
            if len(nums) < 2: _st_fail('autoplot() needs two numeric columns')
            return st_gg_render({'class': 'ggplot', 'data': x, 'aes': {'x': nums[0], 'y': nums[1]}, 'layers': [{'geom': 'point'}], 'labels': {}, 'facet': None}, 640, 400)
        _st_fail(f'no autoplot() for class "{c}"')
    define('autoplot', 1, -1, lambda a, l: dispatch('autoplot', a, autoplot_default))

    # literate programming & interactive apps
    define('knit', 1, 1, lambda a, l: st_knit(s_(a[0], 'the document')))
    define('app_slider', 4, 4, lambda a, l: st_app_slider(s_(a[0], 'the label'), n_(a[1], 'min'), n_(a[2], 'max'), n_(a[3], 'step')))
    define('app_select', 2, 2, lambda a, l: st_app_select(s_(a[0], 'the label'), l_(a[1], 'the options')))
    def _app(a, l):
        if not _st_is_fn(a[2]): _st_fail('interactive_app() needs a render function')
        return st_interactive_app(s_(a[0], 'the title'), a[1], a[2], call_fn)
    define('interactive_app', 3, 3, _app)

    # `summary` / `col` are also HTML tags: statistics unless an HTML page is being
    # built and the argument is not a statistics value (same rule as the browser runtime).
    def is_stats_value(v):
        return isinstance(v, list) or _st_is_num(v) or (isinstance(v, dict) and any(k in v for k in ('names', 'coef_names', 'codes', 'statistic')))
    for nm in ('summary', 'col'):
        stats_fn = builtins[nm]
        tag_fn = builtins.get(f'html_{nm}')
        if tag_fn is None:
            continue
        def make(sf, tf):
            def disp(args, line=0):
                if not web_state['produced'] or (len(args) >= 1 and is_stats_value(args[0])):
                    return sf.func(args, line)
                return tf.func(args, line)
            return disp
        builtins[nm] = SdevBuiltin(nm, make(stats_fn, tag_fn), 0, -1)


class Interpreter:
    def __init__(self, output_callback: Callable[[str], None] = print):
        self.output = output_callback
        self.global_env = Environment()
        self.max_iterations = 1_000_000
        self._fop = {
            'features': {},
            'active': [],
            'requires': {},
            'excludes': {},
            'proceed_stack': [],
        }
        self._register_builtins()
    
    def _register_builtins(self):
        """Register all built-in functions and constants"""
        builtins = self._create_builtins()
        for name, func in builtins.items():
            self.global_env.define(name, func)
        
        # Register constants
        self.global_env.define('PI', math.pi)
        self.global_env.define('TAU', math.tau)
        self.global_env.define('E', math.e)
        self.global_env.define('INFINITY', float('inf'))
    
    def _create_builtins(self) -> Dict[str, SdevBuiltin]:
        """Create all built-in functions"""
        builtins = {}
        
        # ========== Ternary Helper ==========
        def ternary(args, line):
            if len(args) != 3:
                raise SdevError('__ternary__ takes 3 arguments', line)
            condition, then_val, else_val = args
            return then_val if self._is_truthy(condition) else else_val
        builtins['__ternary__'] = SdevBuiltin('__ternary__', ternary, 3, 3)
        
        # ========== Output Functions ==========
        def speak(args, line):
            msg = ' '.join(self._stringify(a) for a in args)
            self.output(msg)
            return None
        builtins['speak'] = SdevBuiltin('speak', speak)
        builtins['say'] = builtins['speak']
        builtins['print'] = builtins['speak']
        builtins['str'] = SdevBuiltin('str', lambda a, l=0: self._stringify(a[0]) if a else '', 1, 1)
        
        def whisper(args, line):
            msg = ''.join(self._stringify(a) for a in args)
            self.output(msg)
            return None
        builtins['whisper'] = SdevBuiltin('whisper', whisper)
        
        def shout(args, line):
            msg = ' '.join(self._stringify(a) for a in args).upper()
            self.output(msg)
            return None
        builtins['shout'] = SdevBuiltin('shout', shout)
        
        # ========== Collection Functions ==========
        def measure(args, line):
            if len(args) != 1:
                raise SdevError('measure() takes exactly 1 argument', line)
            arg = args[0]
            if isinstance(arg, (str, list)):
                return len(arg)
            if isinstance(arg, dict):
                return len(arg)
            raise SdevError('measure() argument must be text, list, or tome', line)
        builtins['measure'] = SdevBuiltin('measure', measure, 1, 1)
        builtins['length'] = builtins['measure']

        # ========== Core aliases (ported from src/lang/builtins misc/string/list/math.ts) ==========
        # Same names and results as the TypeScript runtime, so classic programs
        # print identically in both (gated by scripts/test-python-parity.ts).
        def _num(v, line, fname):
            if isinstance(v, bool) or not isinstance(v, (int, float)):
                raise SdevError(f'{fname}() needs a number', line)
            return v
        def _flatten_minmax(args):
            return args[0] if len(args) == 1 and isinstance(args[0], list) else args
        def b_len(args, line):
            if len(args) != 1:
                raise SdevError('len() takes 1 argument', line)
            return measure(args, line)
        builtins['len'] = SdevBuiltin('len', b_len, 1, 1)
        def b_min(args, line):
            if not args:
                raise SdevError('min() takes at least 1 argument', line)
            return min(_flatten_minmax(args))
        builtins['min'] = SdevBuiltin('min', b_min, 1)
        def b_max(args, line):
            if not args:
                raise SdevError('max() takes at least 1 argument', line)
            return max(_flatten_minmax(args))
        builtins['max'] = SdevBuiltin('max', b_max, 1)
        builtins['abs'] = SdevBuiltin('abs', lambda a, l: abs(_num(a[0], l, 'abs')), 1, 1)
        builtins['floor'] = SdevBuiltin('floor', lambda a, l: math.floor(_num(a[0], l, 'floor')), 1, 1)
        builtins['ceil'] = SdevBuiltin('ceil', lambda a, l: math.ceil(_num(a[0], l, 'ceil')), 1, 1)
        # JavaScript Math.round: halves round up (2.5 -> 3, -2.5 -> -2)
        builtins['round'] = SdevBuiltin('round', lambda a, l: math.floor(_num(a[0], l, 'round') + 0.5), 1, 1)
        def b_sqrt(args, line):
            x = _num(args[0], line, 'sqrt')
            return math.sqrt(x) if x >= 0 else float('nan')
        builtins['sqrt'] = SdevBuiltin('sqrt', b_sqrt, 1, 1)
        def b_pow(args, line):
            if len(args) != 2:
                raise SdevError('pow() takes 2 arguments (base, exponent)', line)
            return _num(args[0], line, 'pow') ** _num(args[1], line, 'pow')
        builtins['pow'] = SdevBuiltin('pow', b_pow, 2, 2)
        def b_int(args, line):
            v = args[0]
            try:
                if isinstance(v, str):
                    m = re.match(r'\s*[+-]?\d+', v)
                    if not m:
                        raise ValueError
                    return int(m.group(0))
                return int(math.trunc(float(v)))
            except (ValueError, TypeError, OverflowError):
                raise SdevError(f'Cannot convert to integer: {self._stringify(v)}', line)
        builtins['int'] = SdevBuiltin('int', b_int, 1, 1)
        def b_num(args, line):
            v = args[0]
            try:
                if isinstance(v, bool):
                    return 1 if v else 0
                if v is None:
                    return 0
                if isinstance(v, str):
                    return 0 if v.strip() == '' else float(v) if not re.fullmatch(r'\s*[+-]?\d+\s*', v) else int(v)
                return v if isinstance(v, (int, float)) else float(v)
            except (ValueError, TypeError):
                raise SdevError(f'Cannot convert to number: {self._stringify(v)}', line)
        builtins['num'] = SdevBuiltin('num', b_num, 1, 1)
        def b_range(args, line):
            if len(args) < 1 or len(args) > 3:
                raise SdevError('range() takes 1-3 arguments', line)
            nums = [_num(x, line, 'range') for x in args]
            start, end, step = (0, nums[0], 1) if len(nums) == 1 else (nums[0], nums[1], nums[2] if len(nums) == 3 else 1)
            if step == 0:
                raise SdevError('range() step cannot be 0', line)
            out, i = [], start
            while (i < end) if step > 0 else (i > end):
                out.append(i)
                i += step
            return out
        builtins['range'] = SdevBuiltin('range', b_range, 1, 3)
        def b_typeof(args, line):
            v = args[0]
            if v is None:
                return 'void'
            if isinstance(v, bool):
                return 'truth'
            if isinstance(v, (int, float)):
                return 'number'
            if isinstance(v, str):
                return 'text'
            if isinstance(v, list):
                return 'list'
            if isinstance(v, (SdevBuiltin, SdevUserFunc, SdevLambda, SdevBoundMethod)):
                return 'conjuration'
            if isinstance(v, SdevClass):
                return 'class'
            return 'tome'
        builtins['typeof'] = SdevBuiltin('typeof', b_typeof, 1, 1)
        def _tome(args, line, fname):
            if len(args) != 1:
                raise SdevError(f'{fname}() takes 1 argument', line)
            if not isinstance(args[0], dict):
                raise SdevError('Argument must be a tome', line)
            return args[0]
        builtins['keys'] = SdevBuiltin('keys', lambda a, l: list(_tome(a, l, 'keys').keys()), 1, 1)
        builtins['values'] = SdevBuiltin('values', lambda a, l: list(_tome(a, l, 'values').values()), 1, 1)
        def _ends(fname, pick):
            def f(args, line):
                if len(args) != 1:
                    raise SdevError(f'{fname}() takes 1 argument', line)
                v = args[0]
                if isinstance(v, list):
                    return pick(v) if v else None
                if isinstance(v, str):
                    return pick(v) if v else ''
                raise SdevError('Argument must be a list or text', line)
            return f
        builtins['first'] = SdevBuiltin('first', _ends('first', lambda v: v[0]), 1, 1)
        builtins['last'] = SdevBuiltin('last', _ends('last', lambda v: v[-1]), 1, 1)
        def _texts(args, line, fname):
            if len(args) != 2:
                raise SdevError(f'{fname}() takes 2 arguments', line)
            if not isinstance(args[0], str) or not isinstance(args[1], str):
                raise SdevError('Arguments must be text', line)
            return args
        builtins['startswith'] = SdevBuiltin('startswith', lambda a, l: (lambda t: t[0].startswith(t[1]))(_texts(a, l, 'startswith')), 2, 2)
        builtins['endswith'] = SdevBuiltin('endswith', lambda a, l: (lambda t: t[0].endswith(t[1]))(_texts(a, l, 'endswith')), 2, 2)
        def b_repeat(args, line):
            if len(args) != 2:
                raise SdevError('repeat() takes 2 arguments (text, count)', line)
            if not isinstance(args[0], str):
                raise SdevError('First argument must be text', line)
            return args[0] * max(0, math.floor(_num(args[1], line, 'repeat')))
        builtins['repeat'] = SdevBuiltin('repeat', b_repeat, 2, 2)
        builtins['chr'] = SdevBuiltin('chr', lambda a, l: chr(int(_num(a[0], l, 'chr'))), 1, 1)
        def b_ord(args, line):
            if not isinstance(args[0], str) or not args[0]:
                raise SdevError('Argument must be a non-empty string', line)
            idx = int(args[1]) if len(args) == 2 else 0
            return ord(args[0][idx]) if 0 <= idx < len(args[0]) else 0
        builtins['ord'] = SdevBuiltin('ord', b_ord, 1, 2)
        def _quantifier(fname, combine):
            def f(args, line):
                if len(args) != 2:
                    raise SdevError(f'{fname}() takes 2 arguments (list, predicate)', line)
                if not isinstance(args[0], list):
                    raise SdevError('First argument must be a list', line)
                return combine(self._is_truthy(self._call_function(args[1], [x], line)) for x in args[0])
            return f
        builtins['all'] = SdevBuiltin('all', _quantifier('all', all), 2, 2)
        builtins['any'] = SdevBuiltin('any', _quantifier('any', any), 2, 2)
        
        def sequence(args, line):
            if len(args) < 1 or len(args) > 3:
                raise SdevError('sequence() takes 1 to 3 arguments', line)
            if len(args) == 1:
                return list(range(int(args[0])))
            elif len(args) == 2:
                return list(range(int(args[0]), int(args[1])))
            else:
                return list(range(int(args[0]), int(args[1]), int(args[2])))
        builtins['sequence'] = SdevBuiltin('sequence', sequence, 1, 3)
        
        def gather(args, line):
            if len(args) != 2:
                raise SdevError('gather() takes 2 arguments', line)
            arr = args[0]
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            arr.append(args[1])
            return arr
        builtins['gather'] = SdevBuiltin('gather', gather, 2, 2)
        
        def pluck(args, line):
            if len(args) != 1:
                raise SdevError('pluck() takes 1 argument', line)
            arr = args[0]
            if not isinstance(arr, list):
                raise SdevError('Argument must be a list', line)
            if len(arr) == 0:
                raise SdevError('Cannot pluck from empty list', line)
            return arr.pop()
        builtins['pluck'] = SdevBuiltin('pluck', pluck, 1, 1)
        
        def snatch(args, line):
            """snatch(text, start, end?) -> substring; snatch(list, index) -> remove and return item (parity with misc.ts)"""
            if len(args) < 2:
                raise SdevError('snatch() takes 2-3 arguments', line)
            if isinstance(args[0], str):
                text = args[0]
                n = len(text)
                def _ix(v):
                    v = int(v)
                    return max(0, n + v) if v < 0 else min(v, n)
                start = _ix(args[1])
                end = _ix(args[2]) if len(args) == 3 and args[2] is not None else n
                return text[start:end] if start < end else ''
            if isinstance(args[0], list):
                if isinstance(args[1], bool) or not isinstance(args[1], (int, float)):
                    raise SdevError('Second argument must be a number', line)
                arr = args[0]
                idx = int(args[1])
                if idx < 0:
                    idx += len(arr)
                if idx < 0 or idx >= len(arr):
                    raise SdevError('Index out of bounds', line)
                return arr.pop(idx)
            raise SdevError('First argument must be text or list', line)
        builtins['snatch'] = SdevBuiltin('snatch', snatch, 2, 3)
        
        def insert(args, line):
            """Insert item at index"""
            if len(args) != 3:
                raise SdevError('insert() takes 3 arguments (list, index, item)', line)
            arr = args[0]
            idx = int(args[1])
            item = args[2]
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            arr.insert(idx, item)
            return arr
        builtins['insert'] = SdevBuiltin('insert', insert, 3, 3)
        
        def portion(args, line):
            if len(args) < 2 or len(args) > 3:
                raise SdevError('portion() takes 2 or 3 arguments', line)
            arr = args[0]
            if not isinstance(arr, (list, str)):
                raise SdevError('First argument must be a list or text', line)
            start = int(args[1])
            end = int(args[2]) if len(args) == 3 else None
            return arr[start:end]
        builtins['portion'] = SdevBuiltin('portion', portion, 2, 3)
        
        def weave(args, line):
            if len(args) != 2:
                raise SdevError('weave() takes 2 arguments', line)
            arr = args[0]
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            sep = args[1]
            if not isinstance(sep, str):
                raise SdevError('Second argument must be text', line)
            return sep.join(self._stringify(item) for item in arr)
        builtins['weave'] = SdevBuiltin('weave', weave, 2, 2)
        
        def shatter(args, line):
            if len(args) < 1 or len(args) > 2:
                raise SdevError('shatter() takes 1 or 2 arguments', line)
            text = args[0]
            if not isinstance(text, str):
                raise SdevError('First argument must be text', line)
            sep = args[1] if len(args) > 1 else None
            if sep is not None and not isinstance(sep, str):
                raise SdevError('Second argument must be text', line)
            return text.split(sep)
        builtins['shatter'] = SdevBuiltin('shatter', shatter, 1, 2)
        
        def clone(args, line):
            """Deep copy a value"""
            if len(args) != 1:
                raise SdevError('clone() takes 1 argument', line)
            import copy
            return copy.deepcopy(args[0])
        builtins['clone'] = SdevBuiltin('clone', clone, 1, 1)
        
        # ========== Higher-Order Functions ==========
        def each(args, line):
            if len(args) != 2:
                raise SdevError('each() takes 2 arguments (list, transform)', line)
            arr = args[0]
            fn = args[1]
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            return [self._call_function(fn, [item, i], line) for i, item in enumerate(arr)]
        builtins['each'] = SdevBuiltin('each', each, 2, 2)
        
        def sift(args, line):
            if len(args) != 2:
                raise SdevError('sift() takes 2 arguments (list, predicate)', line)
            arr = args[0]
            fn = args[1]
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            return [item for item in arr if self._is_truthy(self._call_function(fn, [item], line))]
        builtins['sift'] = SdevBuiltin('sift', sift, 2, 2)
        
        def fold(args, line):
            if len(args) != 3:
                raise SdevError('fold() takes 3 arguments (list, initial, reducer)', line)
            arr = args[0]
            acc = args[1]
            fn = args[2]
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            for item in arr:
                acc = self._call_function(fn, [acc, item], line)
            return acc
        builtins['fold'] = SdevBuiltin('fold', fold, 3, 3)
        
        def seek(args, line):
            """Find first element matching predicate"""
            if len(args) != 2:
                raise SdevError('seek() takes 2 arguments (list, predicate)', line)
            arr = args[0]
            fn = args[1]
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            for item in arr:
                if self._is_truthy(self._call_function(fn, [item], line)):
                    return item
            return None
        builtins['seek'] = SdevBuiltin('seek', seek, 2, 2)
        
        def every(args, line):
            """Check if all elements match predicate"""
            if len(args) != 2:
                raise SdevError('every() takes 2 arguments (list, predicate)', line)
            arr = args[0]
            fn = args[1]
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            return all(self._is_truthy(self._call_function(fn, [item], line)) for item in arr)
        builtins['every'] = SdevBuiltin('every', every, 2, 2)
        
        def some(args, line):
            """Check if any element matches predicate"""
            if len(args) != 2:
                raise SdevError('some() takes 2 arguments (list, predicate)', line)
            arr = args[0]
            fn = args[1]
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            return any(self._is_truthy(self._call_function(fn, [item], line)) for item in arr)
        builtins['some'] = SdevBuiltin('some', some, 2, 2)
        
        def zip_lists(args, line):
            """Zip multiple lists together"""
            if len(args) < 2:
                raise SdevError('zip() takes at least 2 arguments', line)
            for arg in args:
                if not isinstance(arg, list):
                    raise SdevError('All arguments must be lists', line)
            return [list(t) for t in zip(*args)]
        builtins['zip'] = SdevBuiltin('zip', zip_lists, 2)
        
        def enumerate_list(args, line):
            """Return list of [index, item] pairs"""
            if len(args) != 1:
                raise SdevError('enumerate() takes 1 argument', line)
            arr = args[0]
            if not isinstance(arr, list):
                raise SdevError('Argument must be a list', line)
            return [[i, item] for i, item in enumerate(arr)]
        builtins['enumerate'] = SdevBuiltin('enumerate', enumerate_list, 1, 1)
        
        # ========== Type Conversion ==========
        def morph(args, line):
            if len(args) != 2:
                raise SdevError('morph() takes 2 arguments (value, type)', line)
            val = args[0]
            target = args[1]
            if not isinstance(target, str):
                raise SdevError('Second argument must be type name', line)
            
            if target == 'number':
                if isinstance(val, (int, float)):
                    return val
                if isinstance(val, str):
                    try:
                        return float(val) if '.' in val else int(val)
                    except ValueError:
                        raise SdevError(f"Cannot morph '{val}' to number", line)
                if isinstance(val, bool):
                    return 1 if val else 0
                raise SdevError('Cannot morph to number', line)
            elif target == 'text':
                return self._stringify(val)
            elif target == 'truth':
                return self._is_truthy(val)
            elif target == 'list':
                if isinstance(val, list):
                    return val
                if isinstance(val, str):
                    return list(val)
                if isinstance(val, dict):
                    return list(val.items())
                raise SdevError('Cannot morph to list', line)
            else:
                raise SdevError(f"Unknown type: {target}", line)
        builtins['morph'] = SdevBuiltin('morph', morph, 2, 2)
        
        def essence(args, line):
            if len(args) != 1:
                raise SdevError('essence() takes 1 argument', line)
            val = args[0]
            if val is None:
                return 'void'
            if isinstance(val, bool):
                return 'truth'
            if isinstance(val, (int, float)):
                return 'number'
            if isinstance(val, str):
                return 'text'
            if isinstance(val, list):
                return 'list'
            if isinstance(val, dict):
                return 'tome'
            if isinstance(val, (SdevBuiltin, SdevUserFunc, SdevLambda)):
                return 'conjuration'
            return 'mystery'
        builtins['essence'] = SdevBuiltin('essence', essence, 1, 1)
        
        # ========== Math Functions ==========
        def magnitude(args, line):
            if len(args) != 1:
                raise SdevError('magnitude() takes 1 argument', line)
            return abs(args[0])
        builtins['magnitude'] = SdevBuiltin('magnitude', magnitude, 1, 1)
        
        def least(args, line):
            if len(args) == 0:
                raise SdevError('least() takes at least 1 argument', line)
            if len(args) == 1 and isinstance(args[0], list):
                if len(args[0]) == 0:
                    raise SdevError('Cannot find least of empty list', line)
                return min(args[0])
            return min(args)
        builtins['least'] = SdevBuiltin('least', least, 1)
        
        def greatest(args, line):
            if len(args) == 0:
                raise SdevError('greatest() takes at least 1 argument', line)
            if len(args) == 1 and isinstance(args[0], list):
                if len(args[0]) == 0:
                    raise SdevError('Cannot find greatest of empty list', line)
                return max(args[0])
            return max(args)
        builtins['greatest'] = SdevBuiltin('greatest', greatest, 1)
        
        def root(args, line):
            if len(args) != 1:
                raise SdevError('root() takes 1 argument', line)
            return math.sqrt(args[0])
        builtins['root'] = SdevBuiltin('root', root, 1, 1)
        
        def ground(args, line):
            if len(args) != 1:
                raise SdevError('ground() takes 1 argument', line)
            return math.floor(args[0])
        builtins['ground'] = SdevBuiltin('ground', ground, 1, 1)
        
        def elevate(args, line):
            if len(args) != 1:
                raise SdevError('elevate() takes 1 argument', line)
            return math.ceil(args[0])
        builtins['elevate'] = SdevBuiltin('elevate', elevate, 1, 1)
        
        def nearby(args, line):
            if len(args) < 1 or len(args) > 2:
                raise SdevError('nearby() takes 1 or 2 arguments', line)
            if len(args) == 2:
                return round(args[0], int(args[1]))
            return round(args[0])
        builtins['nearby'] = SdevBuiltin('nearby', nearby, 1, 2)
        
        def chaos(args, line):
            return random.random()
        builtins['chaos'] = SdevBuiltin('chaos', chaos, 0, 0)
        
        def randint(args, line):
            if len(args) != 2:
                raise SdevError('randint() takes 2 arguments', line)
            return random.randint(int(args[0]), int(args[1]))
        builtins['randint'] = SdevBuiltin('randint', randint, 2, 2)
        
        def pick(args, line):
            if len(args) != 1:
                raise SdevError('pick() takes 1 argument', line)
            arr = args[0]
            if not isinstance(arr, list):
                raise SdevError('Argument must be a list', line)
            if len(arr) == 0:
                return None
            return random.choice(arr)
        builtins['pick'] = SdevBuiltin('pick', pick, 1, 1)
        
        def shuffle(args, line):
            if len(args) != 1:
                raise SdevError('shuffle() takes 1 argument', line)
            arr = args[0]
            if not isinstance(arr, list):
                raise SdevError('Argument must be a list', line)
            shuffled = arr.copy()
            random.shuffle(shuffled)
            return shuffled
        builtins['shuffle'] = SdevBuiltin('shuffle', shuffle, 1, 1)
        
        # Trigonometric functions
        builtins['sin'] = SdevBuiltin('sin', lambda a, l: math.sin(a[0]), 1, 1)
        builtins['cos'] = SdevBuiltin('cos', lambda a, l: math.cos(a[0]), 1, 1)
        builtins['tan'] = SdevBuiltin('tan', lambda a, l: math.tan(a[0]), 1, 1)
        builtins['asin'] = SdevBuiltin('asin', lambda a, l: math.asin(a[0]), 1, 1)
        builtins['acos'] = SdevBuiltin('acos', lambda a, l: math.acos(a[0]), 1, 1)
        builtins['atan'] = SdevBuiltin('atan', lambda a, l: math.atan(a[0]), 1, 1)
        builtins['atan2'] = SdevBuiltin('atan2', lambda a, l: math.atan2(a[0], a[1]), 2, 2)
        builtins['sinh'] = SdevBuiltin('sinh', lambda a, l: math.sinh(a[0]), 1, 1)
        builtins['cosh'] = SdevBuiltin('cosh', lambda a, l: math.cosh(a[0]), 1, 1)
        builtins['tanh'] = SdevBuiltin('tanh', lambda a, l: math.tanh(a[0]), 1, 1)
        
        # Logarithmic functions
        builtins['log'] = SdevBuiltin('log', lambda a, l: math.log(a[0]) if len(a) == 1 else math.log(a[0], a[1]), 1, 2)
        builtins['log10'] = SdevBuiltin('log10', lambda a, l: math.log10(a[0]), 1, 1)
        builtins['log2'] = SdevBuiltin('log2', lambda a, l: math.log2(a[0]), 1, 1)
        builtins['exp'] = SdevBuiltin('exp', lambda a, l: math.exp(a[0]), 1, 1)
        
        # ========== String Functions ==========
        def upper(args, line):
            if len(args) != 1:
                raise SdevError('upper() takes 1 argument', line)
            if not isinstance(args[0], str):
                raise SdevError('Argument must be text', line)
            return args[0].upper()
        builtins['upper'] = SdevBuiltin('upper', upper, 1, 1)
        
        def lower(args, line):
            if len(args) != 1:
                raise SdevError('lower() takes 1 argument', line)
            if not isinstance(args[0], str):
                raise SdevError('Argument must be text', line)
            return args[0].lower()
        builtins['lower'] = SdevBuiltin('lower', lower, 1, 1)
        
        def trim(args, line):
            if len(args) != 1:
                raise SdevError('trim() takes 1 argument', line)
            if not isinstance(args[0], str):
                raise SdevError('Argument must be text', line)
            return args[0].strip()
        builtins['trim'] = SdevBuiltin('trim', trim, 1, 1)
        
        def reverse(args, line):
            if len(args) != 1:
                raise SdevError('reverse() takes 1 argument', line)
            val = args[0]
            if isinstance(val, str):
                return val[::-1]
            if isinstance(val, list):
                return val[::-1]
            raise SdevError('Argument must be text or list', line)
        builtins['reverse'] = SdevBuiltin('reverse', reverse, 1, 1)
        
        def contains(args, line):
            if len(args) != 2:
                raise SdevError('contains() takes 2 arguments', line)
            haystack = args[0]
            needle = args[1]
            if isinstance(haystack, str) and isinstance(needle, str):
                return needle in haystack
            if isinstance(haystack, list):
                return needle in haystack
            if isinstance(haystack, dict):
                return needle in haystack
            raise SdevError('First argument must be text, list, or tome', line)
        builtins['contains'] = SdevBuiltin('contains', contains, 2, 2)
        
        def replace(args, line):
            if len(args) != 3:
                raise SdevError('replace() takes 3 arguments', line)
            text = args[0]
            old = args[1]
            new = args[2]
            if not isinstance(text, str):
                raise SdevError('First argument must be text', line)
            return text.replace(str(old), str(new))
        builtins['replace'] = SdevBuiltin('replace', replace, 3, 3)
        
        def starts(args, line):
            if len(args) != 2:
                raise SdevError('starts() takes 2 arguments', line)
            if not isinstance(args[0], str) or not isinstance(args[1], str):
                raise SdevError('Arguments must be text', line)
            return args[0].startswith(args[1])
        builtins['starts'] = SdevBuiltin('starts', starts, 2, 2)
        
        def ends(args, line):
            if len(args) != 2:
                raise SdevError('ends() takes 2 arguments', line)
            if not isinstance(args[0], str) or not isinstance(args[1], str):
                raise SdevError('Arguments must be text', line)
            return args[0].endswith(args[1])
        builtins['ends'] = SdevBuiltin('ends', ends, 2, 2)
        
        def locate(args, line):
            """Find index of substring or item"""
            if len(args) != 2:
                raise SdevError('locate() takes 2 arguments', line)
            haystack = args[0]
            needle = args[1]
            if isinstance(haystack, str):
                return haystack.find(str(needle))
            if isinstance(haystack, list):
                try:
                    return haystack.index(needle)
                except ValueError:
                    return -1
            raise SdevError('First argument must be text or list', line)
        builtins['locate'] = SdevBuiltin('locate', locate, 2, 2)
        
        def chars(args, line):
            """Convert text to list of characters"""
            if len(args) != 1:
                raise SdevError('chars() takes 1 argument', line)
            if not isinstance(args[0], str):
                raise SdevError('Argument must be text', line)
            return list(args[0])
        builtins['chars'] = SdevBuiltin('chars', chars, 1, 1)

        # ---- recorded serial sessions (.sdevrec), parity with src/lang/hardware/recording.ts ----
        def _rec_lines(args, line, fname):
            if len(args) != 1 or not isinstance(args[0], str):
                raise SdevError(fname + '() takes the text of a .sdevrec recording', line)
            out = []
            for raw in args[0].lstrip('\ufeff').splitlines():
                if not raw.strip() or raw.startswith('#'):
                    continue
                m = re.match(r'^(\d+(?:\.\d+)?)\t(.*)$', raw)
                if m:
                    out.append((float(m.group(1)), m.group(2)))
            out.sort(key=lambda t: t[0])
            return out
        def _rec_num(x):
            return int(x) if float(x).is_integer() else float(x)
        def rec_values(args, line):
            vals = []
            for _ms, text in _rec_lines(args, line, 'rec_values'):
                m = re.search(r'-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?', text)
                if m:
                    vals.append(_rec_num(float(m.group(0))))
            return vals
        def rec_times(args, line):
            return [_rec_num(ms) for ms, _t in _rec_lines(args, line, 'rec_times')]
        builtins['rec_values'] = SdevBuiltin('rec_values', rec_values, 1, 1)
        builtins['rec_times'] = SdevBuiltin('rec_times', rec_times, 1, 1)

        # ---- text-tooling primitives (parity with src/lang/builtins/text.ts) ----
        import re as _re, json as _json
        def _pat(p):
            return p.replace('\\p{L}', '\\w').replace('\\p{N}', '\\d')
        def _fl(f):
            v = 0
            f = f if isinstance(f, str) else ''
            if 'i' in f: v |= _re.I
            if 'm' in f: v |= _re.M
            if 's' in f: v |= _re.S
            return v
        def _jsrepl(r):
            return _re.sub(r'\$(\d)', r'\\\1', r)
        _tb = {
            'lines': lambda a, l: _re.split(r'\r?\n', a[0]),
            'unlines': lambda a, l: '\n'.join(str(x) for x in a[0]),
            'words': lambda a, l: a[0].split(),
            'char_at': lambda a, l: a[0][int(a[1])] if 0 <= int(a[1]) < len(a[0]) else '',
            'code_at': lambda a, l: ord(a[0][int(a[1])]) if 0 <= int(a[1]) < len(a[0]) else -1,
            'find_from': lambda a, l: a[0].find(a[1], int(a[2]) if len(a) > 2 else 0),
            'find_last': lambda a, l: a[0].rfind(a[1]),
            'leading_space': lambda a, l: a[0][:len(a[0]) - len(a[0].lstrip())],
            'is_letter': lambda a, l: a[0] != '' and all(c.isalpha() for c in a[0]),
            'is_digit': lambda a, l: _re.fullmatch(r'[0-9]+', a[0]) is not None,
            'is_space': lambda a, l: a[0] != '' and a[0].isspace(),
            'is_name': lambda a, l: _re.fullmatch(r'[^\W\d]\w*', a[0]) is not None,
            'regex_test': lambda a, l: _re.search(_pat(a[1]), a[0], _fl(a[2] if len(a) > 2 else '')) is not None,
            'regex_capture': lambda a, l: (lambda m: [m.group(0)] + [g or '' for g in m.groups()] if m else None)(_re.search(_pat(a[1]), a[0], _fl(a[2] if len(a) > 2 else ''))),
            'regex_find_all': lambda a, l: [m.group(0) for m in _re.finditer(_pat(a[1]), a[0], _fl(a[2] if len(a) > 2 else ''))],
            'regex_replace': lambda a, l: _re.sub(_pat(a[1]), _jsrepl(a[2]), a[0], flags=_fl(a[3] if len(a) > 3 else '')),
            'quote_text': lambda a, l: _json.dumps(a[0], ensure_ascii=False),
        }
        for _n, _f in _tb.items():
            builtins[_n] = SdevBuiltin(_n, _f, 1, 4)

        def _evaluate(a, l):
            import ast as _ast, operator as _op
            src = str(a[0]).replace('×', '*').replace('÷', '/').replace('−', '-').replace('^', '**')
            src = _re.sub(r'(\d+(?:\.\d+)?)%', r'(\1/100)', src)
            ops = {_ast.Add: _op.add, _ast.Sub: _op.sub, _ast.Mult: _op.mul, _ast.Div: _op.truediv, _ast.Mod: _op.mod, _ast.Pow: _op.pow}
            def ev(n):
                if isinstance(n, _ast.Expression): return ev(n.body)
                if isinstance(n, _ast.Constant) and isinstance(n.value, (int, float)): return n.value
                if isinstance(n, _ast.BinOp) and type(n.op) in ops: return ops[type(n.op)](ev(n.left), ev(n.right))
                if isinstance(n, _ast.UnaryOp) and isinstance(n.op, (_ast.USub, _ast.UAdd)): return -ev(n.operand) if isinstance(n.op, _ast.USub) else ev(n.operand)
                raise SdevError('evaluate(): cannot read "%s"' % a[0], l)
            try:
                v = ev(_ast.parse(src, mode='eval'))
            except SdevError:
                raise
            except Exception:
                raise SdevError('evaluate(): cannot read "%s"' % a[0], l)
            v = round(v, 12)
            return int(v) if float(v).is_integer() else v
        builtins['evaluate'] = SdevBuiltin('evaluate', _evaluate, 1, 1)
        
        def format_str(args, line):
            """Format a string with values"""
            if len(args) < 1:
                raise SdevError('format() takes at least 1 argument', line)
            template = args[0]
            if not isinstance(template, str):
                raise SdevError('First argument must be text', line)
            values = args[1:]
            try:
                return template.format(*values)
            except (IndexError, KeyError) as e:
                raise SdevError(f"Format error: {e}", line)
        builtins['format'] = SdevBuiltin('format', format_str, 1)
        
        def pad_left(args, line):
            if len(args) < 2 or len(args) > 3:
                raise SdevError('padLeft() takes 2 or 3 arguments', line)
            text = str(args[0])
            width = int(args[1])
            fill = args[2] if len(args) > 2 else ' '
            return text.rjust(width, str(fill)[0])
        builtins['padLeft'] = SdevBuiltin('padLeft', pad_left, 2, 3)
        
        def pad_right(args, line):
            if len(args) < 2 or len(args) > 3:
                raise SdevError('padRight() takes 2 or 3 arguments', line)
            text = str(args[0])
            width = int(args[1])
            fill = args[2] if len(args) > 2 else ' '
            return text.ljust(width, str(fill)[0])
        builtins['padRight'] = SdevBuiltin('padRight', pad_right, 2, 3)
        
        # ========== Dict Functions ==========
        def inscriptions(args, line):
            if len(args) != 1:
                raise SdevError('inscriptions() takes 1 argument', line)
            obj = args[0]
            if not isinstance(obj, dict):
                raise SdevError('Argument must be a tome (dict)', line)
            return list(obj.keys())
        builtins['inscriptions'] = SdevBuiltin('inscriptions', inscriptions, 1, 1)
        
        def contents(args, line):
            if len(args) != 1:
                raise SdevError('contents() takes 1 argument', line)
            obj = args[0]
            if not isinstance(obj, dict):
                raise SdevError('Argument must be a tome (dict)', line)
            return list(obj.values())
        builtins['contents'] = SdevBuiltin('contents', contents, 1, 1)
        
        def entries(args, line):
            if len(args) != 1:
                raise SdevError('entries() takes 1 argument', line)
            obj = args[0]
            if not isinstance(obj, dict):
                raise SdevError('Argument must be a tome (dict)', line)
            return [[k, v] for k, v in obj.items()]
        builtins['entries'] = SdevBuiltin('entries', entries, 1, 1)
        
        def merge(args, line):
            """Merge multiple dicts"""
            result = {}
            for arg in args:
                if not isinstance(arg, dict):
                    raise SdevError('All arguments must be tomes', line)
                result.update(arg)
            return result
        builtins['merge'] = SdevBuiltin('merge', merge, 1)
        
        def erase(args, line):
            """Remove key from dict"""
            if len(args) != 2:
                raise SdevError('erase() takes 2 arguments', line)
            obj = args[0]
            key = args[1]
            if not isinstance(obj, dict):
                raise SdevError('First argument must be a tome', line)
            if key in obj:
                del obj[key]
            return obj
        builtins['erase'] = SdevBuiltin('erase', erase, 2, 2)
        
        # ========== Matrix Operations ==========
        def matrix(args, line):
            if len(args) < 2:
                raise SdevError('matrix() takes at least 2 arguments (rows, cols, fill?)', line)
            rows = int(args[0])
            cols = int(args[1])
            fill = args[2] if len(args) > 2 else 0
            return [[fill for _ in range(cols)] for _ in range(rows)]
        builtins['matrix'] = SdevBuiltin('matrix', matrix, 2, 3)
        
        def identity(args, line):
            """Create identity matrix"""
            if len(args) != 1:
                raise SdevError('identity() takes 1 argument', line)
            n = int(args[0])
            return [[1 if i == j else 0 for j in range(n)] for i in range(n)]
        builtins['identity'] = SdevBuiltin('identity', identity, 1, 1)
        
        def transpose(args, line):
            if len(args) != 1:
                raise SdevError('transpose() takes 1 argument', line)
            m = args[0]
            if not isinstance(m, list) or not all(isinstance(row, list) for row in m):
                raise SdevError('Argument must be a 2D list', line)
            if len(m) == 0:
                return []
            return [[m[j][i] for j in range(len(m))] for i in range(len(m[0]))]
        builtins['transpose'] = SdevBuiltin('transpose', transpose, 1, 1)
        
        def dot(args, line):
            if len(args) != 2:
                raise SdevError('dot() takes 2 arguments', line)
            a, b = args[0], args[1]
            if isinstance(a, list) and isinstance(b, list):
                if all(isinstance(x, (int, float)) for x in a) and all(isinstance(x, (int, float)) for x in b):
                    if len(a) != len(b):
                        raise SdevError('Vectors must have same length', line)
                    return sum(x * y for x, y in zip(a, b))
            raise SdevError('Arguments must be numeric lists', line)
        builtins['dot'] = SdevBuiltin('dot', dot, 2, 2)
        
        def matmul(args, line):
            """Matrix multiplication"""
            if len(args) != 2:
                raise SdevError('matmul() takes 2 arguments', line)
            a, b = args[0], args[1]
            if not isinstance(a, list) or not isinstance(b, list):
                raise SdevError('Arguments must be 2D lists', line)
            if len(a) == 0 or len(b) == 0:
                return []
            if len(a[0]) != len(b):
                raise SdevError('Matrix dimensions incompatible', line)
            result = [[0 for _ in range(len(b[0]))] for _ in range(len(a))]
            for i in range(len(a)):
                for j in range(len(b[0])):
                    for k in range(len(b)):
                        result[i][j] += a[i][k] * b[k][j]
            return result
        builtins['matmul'] = SdevBuiltin('matmul', matmul, 2, 2)
        
        def matadd(args, line):
            """Matrix addition"""
            if len(args) != 2:
                raise SdevError('matadd() takes 2 arguments', line)
            a, b = args[0], args[1]
            if not isinstance(a, list) or not isinstance(b, list):
                raise SdevError('Arguments must be 2D lists', line)
            if len(a) != len(b) or (len(a) > 0 and len(a[0]) != len(b[0])):
                raise SdevError('Matrices must have same dimensions', line)
            return [[a[i][j] + b[i][j] for j in range(len(a[0]))] for i in range(len(a))]
        builtins['matadd'] = SdevBuiltin('matadd', matadd, 2, 2)
        
        def matsub(args, line):
            """Matrix subtraction"""
            if len(args) != 2:
                raise SdevError('matsub() takes 2 arguments', line)
            a, b = args[0], args[1]
            if not isinstance(a, list) or not isinstance(b, list):
                raise SdevError('Arguments must be 2D lists', line)
            if len(a) != len(b) or (len(a) > 0 and len(a[0]) != len(b[0])):
                raise SdevError('Matrices must have same dimensions', line)
            return [[a[i][j] - b[i][j] for j in range(len(a[0]))] for i in range(len(a))]
        builtins['matsub'] = SdevBuiltin('matsub', matsub, 2, 2)
        
        def matscale(args, line):
            """Scale matrix by scalar"""
            if len(args) != 2:
                raise SdevError('matscale() takes 2 arguments', line)
            m, scalar = args[0], args[1]
            if not isinstance(m, list):
                raise SdevError('First argument must be a 2D list', line)
            return [[cell * scalar for cell in row] for row in m]
        builtins['matscale'] = SdevBuiltin('matscale', matscale, 2, 2)
        
        def reshape(args, line):
            """Reshape a flat list to 2D"""
            if len(args) != 3:
                raise SdevError('reshape() takes 3 arguments (list, rows, cols)', line)
            arr = args[0]
            rows = int(args[1])
            cols = int(args[2])
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            if len(arr) != rows * cols:
                raise SdevError('List size must equal rows * cols', line)
            return [arr[i*cols:(i+1)*cols] for i in range(rows)]
        builtins['reshape'] = SdevBuiltin('reshape', reshape, 3, 3)
        
        def flatten(args, line):
            """Flatten a 2D list to 1D"""
            if len(args) != 1:
                raise SdevError('flatten() takes 1 argument', line)
            m = args[0]
            if not isinstance(m, list):
                raise SdevError('Argument must be a list', line)
            result = []
            for item in m:
                if isinstance(item, list):
                    result.extend(item)
                else:
                    result.append(item)
            return result
        builtins['flatten'] = SdevBuiltin('flatten', flatten, 1, 1)
        
        def shape(args, line):
            """Get shape of array/matrix"""
            if len(args) != 1:
                raise SdevError('shape() takes 1 argument', line)
            arr = args[0]
            if not isinstance(arr, list):
                return [1]
            if len(arr) == 0:
                return [0]
            if isinstance(arr[0], list):
                return [len(arr), len(arr[0])]
            return [len(arr)]
        builtins['shape'] = SdevBuiltin('shape', shape, 1, 1)
        
        def sum_list(args, line):
            """Sum all elements in a list"""
            if len(args) != 1:
                raise SdevError('sum() takes 1 argument', line)
            arr = args[0]
            if not isinstance(arr, list):
                raise SdevError('Argument must be a list', line)
            total = 0
            for item in arr:
                if isinstance(item, list):
                    total += sum_list([item], line)
                else:
                    total += item
            return total
        builtins['sum'] = SdevBuiltin('sum', sum_list, 1, 1)
        
        def mean(args, line):
            """Calculate mean of list"""
            if len(args) != 1:
                raise SdevError('mean() takes 1 argument', line)
            arr = args[0]
            if not isinstance(arr, list):
                raise SdevError('Argument must be a list', line)
            if len(arr) == 0:
                raise SdevError('Cannot calculate mean of empty list', line)
            return sum(arr) / len(arr)
        builtins['mean'] = SdevBuiltin('mean', mean, 1, 1)
        
        # ========== Sorting Functions ==========
        def sort(args, line):
            if len(args) < 1 or len(args) > 2:
                raise SdevError('sort() takes 1 or 2 arguments', line)
            arr = args[0]
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            if len(args) == 2:
                fn = args[1]
                return sorted(arr, key=lambda x: self._call_function(fn, [x], line))
            return sorted(arr)
        builtins['sort'] = SdevBuiltin('sort', sort, 1, 2)
        
        def sortDesc(args, line):
            if len(args) < 1 or len(args) > 2:
                raise SdevError('sortDesc() takes 1 or 2 arguments', line)
            arr = args[0]
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            if len(args) == 2:
                fn = args[1]
                return sorted(arr, key=lambda x: self._call_function(fn, [x], line), reverse=True)
            return sorted(arr, reverse=True)
        builtins['sortDesc'] = SdevBuiltin('sortDesc', sortDesc, 1, 2)
        
        def unique(args, line):
            if len(args) != 1:
                raise SdevError('unique() takes 1 argument', line)
            arr = args[0]
            if not isinstance(arr, list):
                raise SdevError('Argument must be a list', line)
            seen = []
            result = []
            for item in arr:
                if item not in seen:
                    seen.append(item)
                    result.append(item)
            return result
        builtins['unique'] = SdevBuiltin('unique', unique, 1, 1)
        
        def count(args, line):
            if len(args) != 2:
                raise SdevError('count() takes 2 arguments', line)
            arr = args[0]
            item = args[1]
            if not isinstance(arr, list):
                raise SdevError('First argument must be a list', line)
            return arr.count(item)
        builtins['count'] = SdevBuiltin('count', count, 2, 2)
        
        # ========== Set Operations ==========
        def union(args, line):
            if len(args) != 2:
                raise SdevError('union() takes 2 arguments', line)
            a, b = args[0], args[1]
            if not isinstance(a, list) or not isinstance(b, list):
                raise SdevError('Arguments must be lists', line)
            result = a.copy()
            for item in b:
                if item not in result:
                    result.append(item)
            return result
        builtins['union'] = SdevBuiltin('union', union, 2, 2)
        
        def intersect(args, line):
            if len(args) != 2:
                raise SdevError('intersect() takes 2 arguments', line)
            a, b = args[0], args[1]
            if not isinstance(a, list) or not isinstance(b, list):
                raise SdevError('Arguments must be lists', line)
            return [item for item in a if item in b]
        builtins['intersect'] = SdevBuiltin('intersect', intersect, 2, 2)
        
        def difference(args, line):
            if len(args) != 2:
                raise SdevError('difference() takes 2 arguments', line)
            a, b = args[0], args[1]
            if not isinstance(a, list) or not isinstance(b, list):
                raise SdevError('Arguments must be lists', line)
            return [item for item in a if item not in b]
        builtins['difference'] = SdevBuiltin('difference', difference, 2, 2)
        
        # ========== JSON ==========
        def etch(args, line):
            if len(args) < 1 or len(args) > 2:
                raise SdevError('etch() takes 1 or 2 arguments', line)
            indent = None
            if len(args) == 2:
                indent = int(args[1])
            return json.dumps(args[0], indent=indent, default=str)
        builtins['etch'] = SdevBuiltin('etch', etch, 1, 2)
        
        def unetch(args, line):
            if len(args) != 1:
                raise SdevError('unetch() takes 1 argument', line)
            try:
                return json.loads(args[0])
            except json.JSONDecodeError as e:
                raise SdevError(f'Invalid JSON: {e}', line)
        builtins['unetch'] = SdevBuiltin('unetch', unetch, 1, 1)
        
        # ========== File I/O ==========
        def inscribe(args, line):
            if len(args) != 2:
                raise SdevError('inscribe() takes 2 arguments (path, content)', line)
            path = args[0]
            content = self._stringify(args[1])
            try:
                with open(path, 'w', encoding='utf-8') as f:
                    f.write(content)
                return True
            except Exception as e:
                raise SdevError(f"Failed to write file: {e}", line)
        builtins['inscribe'] = SdevBuiltin('inscribe', inscribe, 2, 2)
        
        def decipher(args, line):
            if len(args) != 1:
                raise SdevError('decipher() takes 1 argument (path)', line)
            path = args[0]
            try:
                with open(path, 'r', encoding='utf-8') as f:
                    return f.read()
            except Exception as e:
                raise SdevError(f"Failed to read file: {e}", line)
        builtins['decipher'] = SdevBuiltin('decipher', decipher, 1, 1)
        
        def appendFile(args, line):
            if len(args) != 2:
                raise SdevError('appendFile() takes 2 arguments', line)
            path = args[0]
            content = self._stringify(args[1])
            try:
                with open(path, 'a', encoding='utf-8') as f:
                    f.write(content)
                return True
            except Exception as e:
                raise SdevError(f"Failed to append to file: {e}", line)
        builtins['appendFile'] = SdevBuiltin('appendFile', appendFile, 2, 2)
        
        def fileExists(args, line):
            if len(args) != 1:
                raise SdevError('fileExists() takes 1 argument', line)
            return os.path.exists(args[0])
        builtins['fileExists'] = SdevBuiltin('fileExists', fileExists, 1, 1)
        
        def deleteFile(args, line):
            if len(args) != 1:
                raise SdevError('deleteFile() takes 1 argument', line)
            try:
                os.remove(args[0])
                return True
            except Exception as e:
                raise SdevError(f"Failed to delete file: {e}", line)
        builtins['deleteFile'] = SdevBuiltin('deleteFile', deleteFile, 1, 1)
        
        def listDir(args, line):
            if len(args) != 1:
                raise SdevError('listDir() takes 1 argument', line)
            try:
                return os.listdir(args[0])
            except Exception as e:
                raise SdevError(f"Failed to list directory: {e}", line)
        builtins['listDir'] = SdevBuiltin('listDir', listDir, 1, 1)
        
        # ========== Networking ==========
        def fetch(args, line):
            if len(args) < 1:
                raise SdevError('fetch() takes 1 or 2 arguments', line)
            url = args[0]
            options = args[1] if len(args) > 1 else {}
            try:
                method = options.get('method', 'GET') if isinstance(options, dict) else 'GET'
                headers = options.get('headers', {}) if isinstance(options, dict) else {}
                body = options.get('body') if isinstance(options, dict) else None
                
                req = urllib.request.Request(url, method=method)
                for key, value in headers.items():
                    req.add_header(key, value)
                
                if body:
                    if isinstance(body, (dict, list)):
                        body = json.dumps(body).encode('utf-8')
                        req.add_header('Content-Type', 'application/json')
                    else:
                        body = str(body).encode('utf-8')
                    req.data = body
                
                with urllib.request.urlopen(req, timeout=30) as response:
                    content = response.read().decode('utf-8')
                    try:
                        return json.loads(content)
                    except json.JSONDecodeError:
                        return content
            except urllib.error.URLError as e:
                raise SdevError(f"Network error: {e}", line)
            except Exception as e:
                raise SdevError(f"Fetch failed: {e}", line)
        builtins['fetch'] = SdevBuiltin('fetch', fetch, 1, 2)
        
        # ========== Date/Time ==========
        import time as time_module
        import datetime
        
        def now(args, line):
            return time_module.time()
        builtins['now'] = SdevBuiltin('now', now, 0, 0)
        
        def timestamp(args, line):
            return int(time_module.time() * 1000)
        builtins['timestamp'] = SdevBuiltin('timestamp', timestamp, 0, 0)
        
        def formatTime(args, line):
            if len(args) < 1:
                raise SdevError('formatTime() takes 1 or 2 arguments', line)
            ts = args[0]
            fmt = args[1] if len(args) > 1 else '%Y-%m-%d %H:%M:%S'
            return datetime.datetime.fromtimestamp(ts).strftime(fmt)
        builtins['formatTime'] = SdevBuiltin('formatTime', formatTime, 1, 2)
        
        def sleep(args, line):
            if len(args) != 1:
                raise SdevError('sleep() takes 1 argument', line)
            time_module.sleep(args[0])
            return None
        builtins['sleep'] = SdevBuiltin('sleep', sleep, 1, 1)
        
        # ========== Utility ==========
        def version(args, line):
            return __version__
        builtins['version'] = SdevBuiltin('version', version, 0, 0)
        
        def exit_fn(args, line):
            code = int(args[0]) if len(args) > 0 else 0
            sys.exit(code)
        builtins['exit'] = SdevBuiltin('exit', exit_fn, 0, 1)
        
        def input_fn(args, line):
            prompt = self._stringify(args[0]) if len(args) > 0 else ''
            return input(prompt)
        builtins['input'] = SdevBuiltin('input', input_fn, 0, 1)
        
        def debug(args, line):
            """Print debug info about a value"""
            for arg in args:
                self.output(f"[DEBUG] Type: {self._get_type(arg)}, Value: {self._stringify(arg)}")
            return None
        builtins['debug'] = SdevBuiltin('debug', debug)
        
        def assert_fn(args, line):
            if len(args) < 1:
                raise SdevError('assert() takes at least 1 argument', line)
            condition = args[0]
            message = args[1] if len(args) > 1 else 'Assertion failed'
            if not self._is_truthy(condition):
                raise SdevError(str(message), line)
            return True
        builtins['assert'] = SdevBuiltin('assert', assert_fn, 1, 2)
        
        # ========== Ternary helper ==========
        def ternary(args, line):
            if len(args) != 3:
                raise SdevError('Invalid ternary expression', line)
            return args[1] if self._is_truthy(args[0]) else args[2]
        builtins['__ternary__'] = SdevBuiltin('__ternary__', ternary, 3, 3)
        
        # ========== Data Structure Constructors ==========
        def create_set(args, line):
            items = args[0] if len(args) > 0 and isinstance(args[0], list) else []
            return SdevSet(items)
        builtins['Set'] = SdevBuiltin('Set', create_set, 0, 1)
        
        def create_map(args, line):
            m = SdevMap()
            if len(args) > 0 and isinstance(args[0], list):
                for item in args[0]:
                    if isinstance(item, list) and len(item) >= 2:
                        m.set(item[0], item[1])
            return m
        builtins['Map'] = SdevBuiltin('Map', create_map, 0, 1)
        
        def create_queue(args, line):
            q = SdevQueue()
            if len(args) > 0 and isinstance(args[0], list):
                for item in args[0]:
                    q.enqueue(item)
            return q
        builtins['Queue'] = SdevBuiltin('Queue', create_queue, 0, 1)
        
        def create_stack(args, line):
            s = SdevStack()
            if len(args) > 0 and isinstance(args[0], list):
                for item in args[0]:
                    s.push(item)
            return s
        builtins['Stack'] = SdevBuiltin('Stack', create_stack, 0, 1)
        
        def create_linked_list(args, line):
            ll = SdevLinkedList()
            if len(args) > 0 and isinstance(args[0], list):
                for item in args[0]:
                    ll.append(item)
            return ll
        builtins['LinkedList'] = SdevBuiltin('LinkedList', create_linked_list, 0, 1)
        
        # ========== Graphics/Game Dev Functions ==========
        
        # Graphics state tracking (for Python CLI - outputs commands)
        graphics_state = {
            'canvas_width': 800,
            'canvas_height': 600,
            'fill_color': 'white',
            'stroke_color': 'black',
            'stroke_width': 1,
            'fill_enabled': True,
            'stroke_enabled': True,
            'alpha': 1.0,
            'font_family': 'Arial',
            'font_style': 'normal',
            'font_size': 16,
            'text_align_h': 'left',
            'text_align_v': 'alphabetic',
            'turtle': {
                'x': 200, 'y': 200, 'angle': -90,
                'pen_down': True, 'color': '#00ff88', 'width': 2
            },
            'sprites': {},
            'sprite_id': 0,
            'commands': []  # Store graphics commands for batch output
        }
        
        def emit_gfx(cmd):
            """Emit a graphics command (for integration with canvas)"""
            graphics_state['commands'].append(cmd)
            return cmd
        
        # Canvas Setup
        def canvas(args, line):
            if len(args) != 2:
                raise SdevError('canvas() takes 2 arguments (width, height)', line)
            graphics_state['canvas_width'] = args[0]
            graphics_state['canvas_height'] = args[1]
            return emit_gfx({'type': 'canvas', 'width': args[0], 'height': args[1]})
        builtins['canvas'] = SdevBuiltin('canvas', canvas, 2, 2)
        
        def clear(args, line):
            color = args[0] if len(args) > 0 else '#1a1a2e'
            return emit_gfx({'type': 'clear', 'color': str(color)})
        builtins['clear'] = SdevBuiltin('clear', clear, 0, 1)
        
        def background(args, line):
            if len(args) < 1:
                raise SdevError('background() takes at least 1 argument', line)
            return emit_gfx({'type': 'background', 'color': str(args[0])})
        builtins['background'] = SdevBuiltin('background', background, 1, 1)
        
        # Drawing State
        def fill(args, line):
            if len(args) != 1:
                raise SdevError('fill() takes 1 argument (color)', line)
            graphics_state['fill_color'] = str(args[0])
            graphics_state['fill_enabled'] = True
            return emit_gfx({'type': 'fill', 'color': str(args[0])})
        builtins['fill'] = SdevBuiltin('fill', fill, 1, 1)
        
        def noFill(args, line):
            graphics_state['fill_enabled'] = False
            return emit_gfx({'type': 'noFill'})
        builtins['noFill'] = SdevBuiltin('noFill', noFill, 0, 0)
        
        def stroke(args, line):
            if len(args) < 1 or len(args) > 2:
                raise SdevError('stroke() takes 1-2 arguments (color, width?)', line)
            graphics_state['stroke_color'] = str(args[0])
            graphics_state['stroke_width'] = args[1] if len(args) > 1 else 1
            graphics_state['stroke_enabled'] = True
            return emit_gfx({'type': 'stroke', 'color': str(args[0]), 'width': args[1] if len(args) > 1 else 1})
        builtins['stroke'] = SdevBuiltin('stroke', stroke, 1, 2)
        
        def noStroke(args, line):
            graphics_state['stroke_enabled'] = False
            return emit_gfx({'type': 'noStroke'})
        builtins['noStroke'] = SdevBuiltin('noStroke', noStroke, 0, 0)
        
        def lineWidth(args, line):
            if len(args) != 1:
                raise SdevError('lineWidth() takes 1 argument', line)
            graphics_state['stroke_width'] = args[0]
            return emit_gfx({'type': 'lineWidth', 'width': args[0]})
        builtins['lineWidth'] = SdevBuiltin('lineWidth', lineWidth, 1, 1)
        
        def lineCap(args, line):
            if len(args) != 1:
                raise SdevError('lineCap() takes 1 argument (round, square, butt)', line)
            return emit_gfx({'type': 'lineCap', 'cap': str(args[0])})
        builtins['lineCap'] = SdevBuiltin('lineCap', lineCap, 1, 1)
        
        def lineJoin(args, line):
            if len(args) != 1:
                raise SdevError('lineJoin() takes 1 argument (round, bevel, miter)', line)
            return emit_gfx({'type': 'lineJoin', 'join': str(args[0])})
        builtins['lineJoin'] = SdevBuiltin('lineJoin', lineJoin, 1, 1)
        
        def alpha(args, line):
            if len(args) != 1:
                raise SdevError('alpha() takes 1 argument (0-1)', line)
            graphics_state['alpha'] = args[0]
            return emit_gfx({'type': 'alpha', 'value': args[0]})
        builtins['alpha'] = SdevBuiltin('alpha', alpha, 1, 1)
        
        def shadow(args, line):
            if len(args) < 3:
                raise SdevError('shadow() takes 3-4 arguments (color, blur, offsetX, offsetY?)', line)
            return emit_gfx({
                'type': 'shadow', 
                'color': str(args[0]), 
                'blur': args[1],
                'offsetX': args[2],
                'offsetY': args[3] if len(args) > 3 else args[2]
            })
        builtins['shadow'] = SdevBuiltin('shadow', shadow, 3, 4)
        
        def noShadow(args, line):
            return emit_gfx({'type': 'noShadow'})
        builtins['noShadow'] = SdevBuiltin('noShadow', noShadow, 0, 0)
        
        # Basic Shapes
        def rect(args, line):
            if len(args) < 4:
                raise SdevError('rect() takes 4-5 arguments (x, y, w, h, radius?)', line)
            return emit_gfx({'type': 'rect', 'x': args[0], 'y': args[1], 'w': args[2], 'h': args[3], 'radius': args[4] if len(args) > 4 else 0})
        builtins['rect'] = SdevBuiltin('rect', rect, 4, 5)
        
        def circle(args, line):
            if len(args) != 3:
                raise SdevError('circle() takes 3 arguments (x, y, radius)', line)
            return emit_gfx({'type': 'circle', 'x': args[0], 'y': args[1], 'r': args[2]})
        builtins['circle'] = SdevBuiltin('circle', circle, 3, 3)
        
        def ellipse(args, line):
            if len(args) < 4:
                raise SdevError('ellipse() takes 4-5 arguments (x, y, rx, ry, rotation?)', line)
            return emit_gfx({'type': 'ellipse', 'x': args[0], 'y': args[1], 'rx': args[2], 'ry': args[3], 'rotation': args[4] if len(args) > 4 else 0})
        builtins['ellipse'] = SdevBuiltin('ellipse', ellipse, 4, 5)
        
        def arc(args, line):
            if len(args) < 5:
                raise SdevError('arc() takes 5-6 arguments (x, y, radius, startAngle, endAngle, ccw?)', line)
            return emit_gfx({
                'type': 'arc', 
                'x': args[0], 'y': args[1], 
                'r': args[2], 
                'start': args[3], 'end': args[4],
                'ccw': args[5] if len(args) > 5 else False
            })
        builtins['arc'] = SdevBuiltin('arc', arc, 5, 6)
        
        def gfx_line(args, line):
            if len(args) != 4:
                raise SdevError('line() takes 4 arguments (x1, y1, x2, y2)', line)
            return emit_gfx({'type': 'line', 'x1': args[0], 'y1': args[1], 'x2': args[2], 'y2': args[3]})
        builtins['line'] = SdevBuiltin('line', gfx_line, 4, 4)
        
        def point(args, line):
            if len(args) < 2:
                raise SdevError('point() takes 2-3 arguments (x, y, size?)', line)
            return emit_gfx({'type': 'point', 'x': args[0], 'y': args[1], 'size': args[2] if len(args) > 2 else 1})
        builtins['point'] = SdevBuiltin('point', point, 2, 3)
        
        def triangle(args, line):
            if len(args) != 6:
                raise SdevError('triangle() takes 6 arguments (x1, y1, x2, y2, x3, y3)', line)
            return emit_gfx({'type': 'triangle', 'x1': args[0], 'y1': args[1], 'x2': args[2], 'y2': args[3], 'x3': args[4], 'y3': args[5]})
        builtins['triangle'] = SdevBuiltin('triangle', triangle, 6, 6)
        
        def polygon(args, line):
            if len(args) < 1:
                raise SdevError('polygon() takes points [[x,y], ...]', line)
            points = args[0]
            if not isinstance(points, list):
                raise SdevError('polygon() argument must be a list of points', line)
            return emit_gfx({'type': 'polygon', 'points': points})
        builtins['polygon'] = SdevBuiltin('polygon', polygon, 1, 1)
        
        def star(args, line):
            if len(args) < 4:
                raise SdevError('star() takes 4-5 arguments (x, y, outerRadius, innerRadius, points?)', line)
            return emit_gfx({
                'type': 'star', 
                'x': args[0], 'y': args[1], 
                'outer': args[2], 'inner': args[3], 
                'points': args[4] if len(args) > 4 else 5
            })
        builtins['star'] = SdevBuiltin('star', star, 4, 5)
        
        def heart(args, line):
            if len(args) != 3:
                raise SdevError('heart() takes 3 arguments (x, y, size)', line)
            return emit_gfx({'type': 'heart', 'x': args[0], 'y': args[1], 'size': args[2]})
        builtins['heart'] = SdevBuiltin('heart', heart, 3, 3)
        
        # Text
        def text(args, line):
            if len(args) < 3:
                raise SdevError('text() takes 3-4 arguments (str, x, y, size?)', line)
            return emit_gfx({'type': 'text', 'text': str(args[0]), 'x': args[1], 'y': args[2], 'size': args[3] if len(args) > 3 else 16})
        builtins['text'] = SdevBuiltin('text', text, 3, 4)
        
        def textAlign(args, line):
            if len(args) < 1:
                raise SdevError('textAlign() takes 1-2 arguments (horizontal, vertical?)', line)
            graphics_state['text_align_h'] = str(args[0])
            graphics_state['text_align_v'] = str(args[1]) if len(args) > 1 else 'alphabetic'
            return emit_gfx({'type': 'textAlign', 'horizontal': str(args[0]), 'vertical': args[1] if len(args) > 1 else 'alphabetic'})
        builtins['textAlign'] = SdevBuiltin('textAlign', textAlign, 1, 2)
        
        def font(args, line):
            if len(args) < 1:
                raise SdevError('font() takes 1-2 arguments (fontFamily, style?)', line)
            graphics_state['font_family'] = str(args[0])
            graphics_state['font_style'] = str(args[1]) if len(args) > 1 else 'normal'
            return emit_gfx({'type': 'font', 'family': str(args[0]), 'style': args[1] if len(args) > 1 else 'normal'})
        builtins['font'] = SdevBuiltin('font', font, 1, 2)
        
        # Gradients
        def linearGradient(args, line):
            if len(args) < 5:
                raise SdevError('linearGradient() takes 5+ arguments (x1, y1, x2, y2, ...colorStops)', line)
            stops = args[4:]
            return emit_gfx({'type': 'linearGradient', 'x1': args[0], 'y1': args[1], 'x2': args[2], 'y2': args[3], 'stops': stops})
        builtins['linearGradient'] = SdevBuiltin('linearGradient', linearGradient, 5)
        
        def radialGradient(args, line):
            if len(args) < 7:
                raise SdevError('radialGradient() takes 7+ arguments (x1, y1, r1, x2, y2, r2, ...colorStops)', line)
            stops = args[6:]
            return emit_gfx({'type': 'radialGradient', 'x1': args[0], 'y1': args[1], 'r1': args[2], 'x2': args[3], 'y2': args[4], 'r2': args[5], 'stops': stops})
        builtins['radialGradient'] = SdevBuiltin('radialGradient', radialGradient, 7)
        
        # Transformations
        def translate(args, line):
            if len(args) != 2:
                raise SdevError('translate() takes 2 arguments (x, y)', line)
            return emit_gfx({'type': 'translate', 'x': args[0], 'y': args[1]})
        builtins['translate'] = SdevBuiltin('translate', translate, 2, 2)
        
        def rotate(args, line):
            if len(args) != 1:
                raise SdevError('rotate() takes 1 argument (angle in radians)', line)
            return emit_gfx({'type': 'rotate', 'angle': args[0]})
        builtins['rotate'] = SdevBuiltin('rotate', rotate, 1, 1)
        
        def scale(args, line):
            if len(args) < 1:
                raise SdevError('scale() takes 1-2 arguments (x, y?)', line)
            return emit_gfx({'type': 'scale', 'x': args[0], 'y': args[1] if len(args) > 1 else args[0]})
        builtins['scale'] = SdevBuiltin('scale', scale, 1, 2)
        
        def save(args, line):
            return emit_gfx({'type': 'save'})
        builtins['save'] = SdevBuiltin('save', save, 0, 0)
        
        def restore(args, line):
            return emit_gfx({'type': 'restore'})
        builtins['restore'] = SdevBuiltin('restore', restore, 0, 0)
        
        def resetTransform(args, line):
            return emit_gfx({'type': 'resetTransform'})
        builtins['resetTransform'] = SdevBuiltin('resetTransform', resetTransform, 0, 0)
        
        # Path Drawing
        def beginPath(args, line):
            return emit_gfx({'type': 'beginPath'})
        builtins['beginPath'] = SdevBuiltin('beginPath', beginPath, 0, 0)
        
        def closePath(args, line):
            return emit_gfx({'type': 'closePath'})
        builtins['closePath'] = SdevBuiltin('closePath', closePath, 0, 0)
        
        def moveTo(args, line):
            if len(args) != 2:
                raise SdevError('moveTo() takes 2 arguments (x, y)', line)
            return emit_gfx({'type': 'moveTo', 'x': args[0], 'y': args[1]})
        builtins['moveTo'] = SdevBuiltin('moveTo', moveTo, 2, 2)
        
        def lineTo(args, line):
            if len(args) != 2:
                raise SdevError('lineTo() takes 2 arguments (x, y)', line)
            return emit_gfx({'type': 'lineTo', 'x': args[0], 'y': args[1]})
        builtins['lineTo'] = SdevBuiltin('lineTo', lineTo, 2, 2)
        
        def bezierTo(args, line):
            if len(args) != 6:
                raise SdevError('bezierTo() takes 6 arguments (cp1x, cp1y, cp2x, cp2y, x, y)', line)
            return emit_gfx({'type': 'bezierTo', 'cp1x': args[0], 'cp1y': args[1], 'cp2x': args[2], 'cp2y': args[3], 'x': args[4], 'y': args[5]})
        builtins['bezierTo'] = SdevBuiltin('bezierTo', bezierTo, 6, 6)
        
        def quadraticTo(args, line):
            if len(args) != 4:
                raise SdevError('quadraticTo() takes 4 arguments (cpx, cpy, x, y)', line)
            return emit_gfx({'type': 'quadraticTo', 'cpx': args[0], 'cpy': args[1], 'x': args[2], 'y': args[3]})
        builtins['quadraticTo'] = SdevBuiltin('quadraticTo', quadraticTo, 4, 4)
        
        def fillPath(args, line):
            return emit_gfx({'type': 'fillPath'})
        builtins['fillPath'] = SdevBuiltin('fillPath', fillPath, 0, 0)
        
        def strokePath(args, line):
            return emit_gfx({'type': 'strokePath'})
        builtins['strokePath'] = SdevBuiltin('strokePath', strokePath, 0, 0)
        
        # Sprite System
        def createSprite(args, line):
            if len(args) < 4:
                raise SdevError('createSprite() takes 4-5 arguments (x, y, width, height, color?)', line)
            sprite_id = graphics_state['sprite_id']
            graphics_state['sprite_id'] += 1
            sprite = SdevSprite(args[0], args[1], args[2], args[3], args[4] if len(args) > 4 else 'white')
            sprite.id = sprite_id
            graphics_state['sprites'][sprite_id] = sprite
            emit_gfx({'type': 'createSprite', 'sprite': {'id': sprite_id, 'x': args[0], 'y': args[1], 'width': args[2], 'height': args[3], 'color': args[4] if len(args) > 4 else 'white'}})
            return sprite
        builtins['createSprite'] = SdevBuiltin('createSprite', createSprite, 4, 5)
        
        def drawSprite(args, line):
            if len(args) != 1:
                raise SdevError('drawSprite() takes 1 argument (sprite)', line)
            sprite = args[0]
            if not isinstance(sprite, SdevSprite):
                raise SdevError('Invalid sprite', line)
            return emit_gfx({'type': 'drawSprite', 'sprite': {'id': getattr(sprite, 'id', 0), 'x': sprite.x, 'y': sprite.y, 'width': sprite.width, 'height': sprite.height, 'color': sprite.color}})
        builtins['drawSprite'] = SdevBuiltin('drawSprite', drawSprite, 1, 1)
        
        def moveSprite(args, line):
            if len(args) != 3:
                raise SdevError('moveSprite() takes 3 arguments (sprite, dx, dy)', line)
            sprite = args[0]
            if not isinstance(sprite, SdevSprite):
                raise SdevError('Invalid sprite', line)
            sprite.x += args[1]
            sprite.y += args[2]
            return sprite
        builtins['moveSprite'] = SdevBuiltin('moveSprite', moveSprite, 3, 3)
        
        def updateSprite(args, line):
            if len(args) != 1:
                raise SdevError('updateSprite() takes 1 argument (sprite)', line)
            sprite = args[0]
            if not isinstance(sprite, SdevSprite):
                raise SdevError('Invalid sprite', line)
            sprite.x += sprite.vx
            sprite.y += sprite.vy
            return sprite
        builtins['updateSprite'] = SdevBuiltin('updateSprite', updateSprite, 1, 1)
        
        def spriteCollides(args, line):
            if len(args) != 2:
                raise SdevError('spriteCollides() takes 2 arguments (sprite1, sprite2)', line)
            a, b = args[0], args[1]
            if not isinstance(a, SdevSprite) or not isinstance(b, SdevSprite):
                raise SdevError('Invalid sprites', line)
            return a.collidesWith(b)
        builtins['spriteCollides'] = SdevBuiltin('spriteCollides', spriteCollides, 2, 2)
        
        # Turtle Graphics
        def turtle_init(args, line):
            t = graphics_state['turtle']
            t['x'], t['y'], t['angle'] = 200, 200, -90
            t['pen_down'], t['color'], t['width'] = True, '#00ff88', 2
            return emit_gfx({'type': 'turtle_reset'})
        builtins['turtle'] = SdevBuiltin('turtle', turtle_init, 0, 0)
        
        def forward(args, line):
            if len(args) != 1:
                raise SdevError('forward() takes 1 argument (distance)', line)
            t = graphics_state['turtle']
            dist = args[0]
            rad = math.radians(t['angle'])
            new_x = t['x'] + math.cos(rad) * dist
            new_y = t['y'] + math.sin(rad) * dist
            if t['pen_down']:
                emit_gfx({'type': 'turtle_line', 'x1': t['x'], 'y1': t['y'], 'x2': new_x, 'y2': new_y, 'color': t['color'], 'width': t['width']})
            t['x'], t['y'] = new_x, new_y
            return emit_gfx({'type': 'turtle_move', 'x': new_x, 'y': new_y, 'angle': t['angle']})
        builtins['forward'] = SdevBuiltin('forward', forward, 1, 1)
        
        def backward(args, line):
            if len(args) != 1:
                raise SdevError('backward() takes 1 argument (distance)', line)
            t = graphics_state['turtle']
            dist = -args[0]
            rad = math.radians(t['angle'])
            new_x = t['x'] + math.cos(rad) * dist
            new_y = t['y'] + math.sin(rad) * dist
            if t['pen_down']:
                emit_gfx({'type': 'turtle_line', 'x1': t['x'], 'y1': t['y'], 'x2': new_x, 'y2': new_y, 'color': t['color'], 'width': t['width']})
            t['x'], t['y'] = new_x, new_y
            return emit_gfx({'type': 'turtle_move', 'x': new_x, 'y': new_y, 'angle': t['angle']})
        builtins['backward'] = SdevBuiltin('backward', backward, 1, 1)
        
        def left(args, line):
            if len(args) != 1:
                raise SdevError('left() takes 1 argument (degrees)', line)
            t = graphics_state['turtle']
            t['angle'] -= args[0]
            return emit_gfx({'type': 'turtle_move', 'x': t['x'], 'y': t['y'], 'angle': t['angle']})
        builtins['left'] = SdevBuiltin('left', left, 1, 1)
        
        def right(args, line):
            if len(args) != 1:
                raise SdevError('right() takes 1 argument (degrees)', line)
            t = graphics_state['turtle']
            t['angle'] += args[0]
            return emit_gfx({'type': 'turtle_move', 'x': t['x'], 'y': t['y'], 'angle': t['angle']})
        builtins['right'] = SdevBuiltin('right', right, 1, 1)
        
        def penup(args, line):
            graphics_state['turtle']['pen_down'] = False
            return None
        builtins['penup'] = SdevBuiltin('penup', penup, 0, 0)
        
        def pendown(args, line):
            graphics_state['turtle']['pen_down'] = True
            return None
        builtins['pendown'] = SdevBuiltin('pendown', pendown, 0, 0)
        
        def pencolor(args, line):
            if len(args) != 1:
                raise SdevError('pencolor() takes 1 argument (color)', line)
            graphics_state['turtle']['color'] = str(args[0])
            return None
        builtins['pencolor'] = SdevBuiltin('pencolor', pencolor, 1, 1)
        
        def penwidth(args, line):
            if len(args) != 1:
                raise SdevError('penwidth() takes 1 argument (width)', line)
            graphics_state['turtle']['width'] = args[0]
            return None
        builtins['penwidth'] = SdevBuiltin('penwidth', penwidth, 1, 1)
        
        def goto(args, line):
            if len(args) != 2:
                raise SdevError('goto() takes 2 arguments (x, y)', line)
            t = graphics_state['turtle']
            new_x, new_y = args[0], args[1]
            if t['pen_down']:
                emit_gfx({'type': 'turtle_line', 'x1': t['x'], 'y1': t['y'], 'x2': new_x, 'y2': new_y, 'color': t['color'], 'width': t['width']})
            t['x'], t['y'] = new_x, new_y
            return emit_gfx({'type': 'turtle_move', 'x': new_x, 'y': new_y, 'angle': t['angle']})
        builtins['goto'] = SdevBuiltin('goto', goto, 2, 2)
        
        def home(args, line):
            t = graphics_state['turtle']
            if t['pen_down']:
                emit_gfx({'type': 'turtle_line', 'x1': t['x'], 'y1': t['y'], 'x2': 200, 'y2': 200, 'color': t['color'], 'width': t['width']})
            t['x'], t['y'], t['angle'] = 200, 200, -90
            return emit_gfx({'type': 'turtle_move', 'x': 200, 'y': 200, 'angle': -90})
        builtins['home'] = SdevBuiltin('home', home, 0, 0)
        
        def setheading(args, line):
            if len(args) != 1:
                raise SdevError('setheading() takes 1 argument (angle)', line)
            t = graphics_state['turtle']
            t['angle'] = args[0] - 90
            return emit_gfx({'type': 'turtle_move', 'x': t['x'], 'y': t['y'], 'angle': t['angle']})
        builtins['setheading'] = SdevBuiltin('setheading', setheading, 1, 1)
        
        def heading(args, line):
            return (graphics_state['turtle']['angle'] + 90) % 360
        builtins['heading'] = SdevBuiltin('heading', heading, 0, 0)
        
        def pos(args, line):
            t = graphics_state['turtle']
            return [t['x'], t['y']]
        builtins['pos'] = SdevBuiltin('pos', pos, 0, 0)
        
        def turtleCircle(args, line):
            if len(args) < 1:
                raise SdevError('turtleCircle() takes 1-2 arguments (radius, steps?)', line)
            radius = args[0]
            steps = int(args[1]) if len(args) > 1 else 36
            t = graphics_state['turtle']
            angle_step = 360 / steps
            dist = (2 * math.pi * radius) / steps
            for _ in range(steps):
                rad = math.radians(t['angle'])
                new_x = t['x'] + math.cos(rad) * dist
                new_y = t['y'] + math.sin(rad) * dist
                if t['pen_down']:
                    emit_gfx({'type': 'turtle_line', 'x1': t['x'], 'y1': t['y'], 'x2': new_x, 'y2': new_y, 'color': t['color'], 'width': t['width']})
                t['x'], t['y'] = new_x, new_y
                t['angle'] += angle_step
            return emit_gfx({'type': 'turtle_move', 'x': t['x'], 'y': t['y'], 'angle': t['angle']})
        builtins['turtleCircle'] = SdevBuiltin('turtleCircle', turtleCircle, 1, 2)
        
        def dot(args, line):
            size = args[0] if len(args) > 0 else 5
            color = str(args[1]) if len(args) > 1 else graphics_state['turtle']['color']
            t = graphics_state['turtle']
            return emit_gfx({'type': 'turtle_dot', 'x': t['x'], 'y': t['y'], 'size': size, 'color': color})
        builtins['dot'] = SdevBuiltin('dot', dot, 0, 2)
        
        def stamp(args, line):
            t = graphics_state['turtle']
            return emit_gfx({'type': 'turtle_stamp', 'x': t['x'], 'y': t['y'], 'angle': t['angle'], 'color': t['color']})
        builtins['stamp'] = SdevBuiltin('stamp', stamp, 0, 0)
        
        # Color Helpers
        def hue(args, line):
            if len(args) < 1 or len(args) > 3:
                raise SdevError('hue() takes 1-3 arguments (h, s?, l?)', line)
            h = args[0]
            s = args[1] if len(args) > 1 else 100
            l = args[2] if len(args) > 2 else 50
            return f'hsl({h}, {s}%, {l}%)'
        builtins['hue'] = SdevBuiltin('hue', hue, 1, 3)
        
        def hsla(args, line):
            if len(args) != 4:
                raise SdevError('hsla() takes 4 arguments (h, s, l, a)', line)
            return f'hsla({args[0]}, {args[1]}%, {args[2]}%, {args[3]})'
        builtins['hsla'] = SdevBuiltin('hsla', hsla, 4, 4)
        
        def randomColor(args, line):
            h = random.randint(0, 360)
            return f'hsl({h}, 70%, 60%)'
        builtins['randomColor'] = SdevBuiltin('randomColor', randomColor, 0, 0)
        
        # Graphics Math Utilities
        def radians(args, line):
            if len(args) != 1:
                raise SdevError('radians() takes 1 argument (degrees)', line)
            return math.radians(args[0])
        builtins['radians'] = SdevBuiltin('radians', radians, 1, 1)
        
        def degrees(args, line):
            if len(args) != 1:
                raise SdevError('degrees() takes 1 argument (radians)', line)
            return math.degrees(args[0])
        builtins['degrees'] = SdevBuiltin('degrees', degrees, 1, 1)
        
        def mapRange(args, line):
            if len(args) != 5:
                raise SdevError('mapRange() takes 5 arguments (value, inMin, inMax, outMin, outMax)', line)
            value, inMin, inMax, outMin, outMax = args
            return outMin + (outMax - outMin) * ((value - inMin) / (inMax - inMin))
        builtins['mapRange'] = SdevBuiltin('mapRange', mapRange, 5, 5)
        
        def constrain(args, line):
            if len(args) != 3:
                raise SdevError('constrain() takes 3 arguments (value, min, max)', line)
            value, min_val, max_val = args
            return max(min_val, min(max_val, value))
        builtins['constrain'] = SdevBuiltin('constrain', constrain, 3, 3)
        
        def dist(args, line):
            if len(args) != 4:
                raise SdevError('dist() takes 4 arguments (x1, y1, x2, y2)', line)
            dx = args[2] - args[0]
            dy = args[3] - args[1]
            return math.sqrt(dx * dx + dy * dy)
        builtins['dist'] = SdevBuiltin('dist', dist, 4, 4)
        
        # Get graphics commands (for integration)
        def getGraphicsCommands(args, line):
            cmds = graphics_state['commands'].copy()
            graphics_state['commands'] = []
            return cmds
        builtins['getGraphicsCommands'] = SdevBuiltin('getGraphicsCommands', getGraphicsCommands, 0, 0)
        
        # Legacy Sprite constructor (backwards compatibility)
        def create_sprite_legacy(args, line):
            x = args[0] if len(args) > 0 else 0
            y = args[1] if len(args) > 1 else 0
            w = args[2] if len(args) > 2 else 32
            h = args[3] if len(args) > 3 else 32
            color = args[4] if len(args) > 4 else "white"
            return SdevSprite(x, y, w, h, color)
        builtins['Sprite'] = SdevBuiltin('Sprite', create_sprite_legacy, 0, 5)
        
        def create_vector2(args, line):
            x = args[0] if len(args) > 0 else 0
            y = args[1] if len(args) > 1 else 0
            return SdevVector2(x, y)
        builtins['Vec2'] = SdevBuiltin('Vec2', create_vector2, 0, 2)
        
        def rgb(args, line):
            if len(args) != 3:
                raise SdevError('rgb() takes 3 arguments', line)
            return SdevColor.rgb(args[0], args[1], args[2])
        builtins['rgb'] = SdevBuiltin('rgb', rgb, 3, 3)
        
        def rgba(args, line):
            if len(args) != 4:
                raise SdevError('rgba() takes 4 arguments', line)
            return SdevColor.rgba(args[0], args[1], args[2], args[3])
        builtins['rgba'] = SdevBuiltin('rgba', rgba, 4, 4)
        
        def hsl_color(args, line):
            if len(args) != 3:
                raise SdevError('hsl() takes 3 arguments', line)
            return SdevColor.hsl(args[0], args[1], args[2])
        builtins['hsl'] = SdevBuiltin('hsl', hsl_color, 3, 3)
        
        def hex_color(args, line):
            if len(args) != 1:
                raise SdevError('hex() takes 1 argument', line)
            return SdevColor.hex(args[0])
        builtins['hex'] = SdevBuiltin('hex', hex_color, 1, 1)
        
        def collides(args, line):
            if len(args) != 2:
                raise SdevError('collides() takes 2 arguments', line)
            a, b = args[0], args[1]
            if isinstance(a, SdevSprite) and isinstance(b, SdevSprite):
                return a.collidesWith(b)
            raise SdevError('collides() requires two Sprites', line)
        builtins['collides'] = SdevBuiltin('collides', collides, 2, 2)
        
        def distance(args, line):
            if len(args) == 2:
                a, b = args[0], args[1]
                if isinstance(a, SdevVector2) and isinstance(b, SdevVector2):
                    return a.distance(b)
                if isinstance(a, SdevSprite) and isinstance(b, SdevSprite):
                    return math.sqrt((a.x - b.x)**2 + (a.y - b.y)**2)
            if len(args) == 4:
                return math.sqrt((args[2] - args[0])**2 + (args[3] - args[1])**2)
            raise SdevError('distance() takes 2 vectors/sprites or 4 numbers', line)
        builtins['distance'] = SdevBuiltin('distance', distance, 2, 4)
        
        def lerp(args, line):
            if len(args) != 3:
                raise SdevError('lerp() takes 3 arguments (a, b, t)', line)
            a, b, t = args[0], args[1], args[2]
            return a + (b - a) * t
        builtins['lerp'] = SdevBuiltin('lerp', lerp, 3, 3)
        
        def clamp(args, line):
            if len(args) != 3:
                raise SdevError('clamp() takes 3 arguments (value, min, max)', line)
            value, min_val, max_val = args[0], args[1], args[2]
            return max(min_val, min(max_val, value))
        builtins['clamp'] = SdevBuiltin('clamp', clamp, 3, 3)
        
        # ========== Async Helpers ==========
        def delay(args, line):
            if len(args) != 1:
                raise SdevError('delay() takes 1 argument (milliseconds)', line)
            import time
            time.sleep(args[0] / 1000)
            return None
        builtins['delay'] = SdevBuiltin('delay', delay, 1, 1)
        
        def promise(args, line):
            value = args[0] if len(args) > 0 else None
            p = SdevPromise()
            p.value = value
            p.resolved = True
            return p
        builtins['Promise'] = SdevBuiltin('Promise', promise, 0, 1)

        # ───────── UI Toolkit (CLI: logs declarative commands) ─────────
        ui_values: Dict[str, Any] = {}
        ui_active = {'root': False}
        def _s(v, fb=''):
            if v is None: return fb
            return v if isinstance(v, str) else self._stringify(v)
        def _log(msg): self.output('[ui] ' + msg)
        def _simple(fmt, sets_root=None):
            def _fn(args, line=0):
                if sets_root is not None:
                    ui_active['root'] = sets_root
                _log(fmt(args))
                return None
            return _fn
        ui_defs = {
            'window':    (lambda a: f'window("{_s(a[0] if a else "sdev App")}", {a[1] if len(a)>1 else 480}, {a[2] if len(a)>2 else 600})', 0, 3, True),
            'endwindow': (lambda a: 'endwindow', 0, 0, False),
            'row':       (lambda a: 'row', 0, 0, None), 'endrow': (lambda a: 'endrow', 0, 0, None),
            'column':    (lambda a: 'column', 0, 0, None), 'endcolumn': (lambda a: 'endcolumn', 0, 0, None),
            'group':     (lambda a: f'group("{_s(a[0] if a else "")}")', 0, 1, None), 'endgroup': (lambda a: 'endgroup', 0, 0, None),
            'tabs':      (lambda a: 'tabs', 0, 0, None), 'endtabs': (lambda a: 'endtabs', 0, 0, None),
            'tab':       (lambda a: f'tab("{_s(a[0] if a else "Tab")}")', 0, 1, None), 'endtab': (lambda a: 'endtab', 0, 0, None),
            'heading':   (lambda a: f'heading("{_s(a[0] if a else "")}", {a[1] if len(a)>1 else 1})', 1, 2, None),
            'label':     (lambda a: f'label("{_s(a[0] if a else "")}")', 1, 1, None),
            'paragraph': (lambda a: f'paragraph("{_s(a[0] if a else "")}")', 1, 1, None),
            'image':     (lambda a: f'image("{_s(a[0] if a else "")}")', 1, 4, None),
            'divider':   (lambda a: 'divider', 0, 0, None),
            'spacer':    (lambda a: f'spacer({a[0] if a else 8})', 0, 1, None),
            'progress':  (lambda a: f'progress({a[0] if a else 0}/{a[1] if len(a)>1 else 100})', 1, 2, None),
            'menu':      (lambda a: f'menu("{_s(a[0] if a else "Menu")}")', 0, 1, None), 'endmenu': (lambda a: 'endmenu', 0, 0, None),
            'show':      (lambda a: 'show()', 0, 0, None),
        }
        for nm, (fmt, mn, mx, sr) in ui_defs.items():
            builtins[nm] = SdevBuiltin(nm, _simple(fmt, sr), mn, mx)
        def _btn(args, line=0):
            label = _s(args[0] if args else 'Button')
            variant = _s(args[2] if len(args) > 2 else 'default')
            _log(f'button("{label}", variant="{variant}")')
            return None
        builtins['button'] = SdevBuiltin('button', _btn, 1, 3)
        def _menuitem(args, line=0):
            _log(f'menuitem("{_s(args[0] if args else "")}")')
            return None
        builtins['menuitem'] = SdevBuiltin('menuitem', _menuitem, 1, 2)
        def _input_ui(args, line=0):
            k = _s(args[0] if args else '')
            if k and k not in ui_values: ui_values[k] = ''
            _log(f'input(bind="{k}", placeholder="{_s(args[1] if len(args)>1 else "")}")')
            return None
        def _textarea(args, line=0):
            k = _s(args[0] if args else '')
            if k and k not in ui_values: ui_values[k] = ''
            _log(f'textarea(bind="{k}", rows={args[2] if len(args)>2 else 4})')
            return None
        builtins['textarea'] = SdevBuiltin('textarea', _textarea, 1, 3)
        def _checkbox(args, line=0):
            k = _s(args[0] if args else '')
            if k and k not in ui_values: ui_values[k] = False
            _log(f'checkbox(bind="{k}", label="{_s(args[1] if len(args)>1 else "")}")')
            return None
        builtins['checkbox'] = SdevBuiltin('checkbox', _checkbox, 1, 2)
        def _slider(args, line=0):
            k = _s(args[0] if args else '')
            mn_ = args[1] if len(args) > 1 else 0
            mx_ = args[2] if len(args) > 2 else 100
            st_ = args[3] if len(args) > 3 else 1
            if k and k not in ui_values: ui_values[k] = mn_
            _log(f'slider(bind="{k}", {mn_}..{mx_} step {st_})')
            return None
        builtins['slider'] = SdevBuiltin('slider', _slider, 1, 4)
        def _select(args, line=0):
            k = _s(args[0] if args else '')
            opts = args[1] if (len(args) > 1 and isinstance(args[1], list)) else []
            opts = [str(o) for o in opts]
            if k and k not in ui_values: ui_values[k] = opts[0] if opts else ''
            _log(f'select(bind="{k}", options={opts})')
            return None
        builtins['select'] = SdevBuiltin('select', _select, 1, 2)
        def _table(args, line=0):
            headers = args[0] if (args and isinstance(args[0], list)) else []
            rows = args[1] if (len(args) > 1 and isinstance(args[1], list)) else []
            _log(f'table({headers}, rows={len(rows)})')
            return None
        builtins['table'] = SdevBuiltin('table', _table, 1, 2)
        def _uiget(args, line=0):
            k = _s(args[0] if args else '')
            return ui_values.get(k)
        builtins['uiget'] = SdevBuiltin('uiget', _uiget, 1, 1)
        def _uiset(args, line=0):
            ui_values[_s(args[0])] = args[1] if len(args) > 1 else None
            return None
        builtins['uiset'] = SdevBuiltin('uiset', _uiset, 2, 2)
        def _alert(args, line=0):
            self.output('[alert] ' + _s(args[0] if args else ''))
            return None
        builtins['alert'] = SdevBuiltin('alert', _alert, 1, 1)
        _register_oce(builtins)
        _register_tensor(builtins)
        _register_autograd(builtins)
        _register_lowlevel(builtins, self)
        if 'str' not in builtins:
            # `str(x)` — text form of any value, as in the browser runtime.
            builtins['str'] = SdevBuiltin('str', lambda a, l: self._stringify(a[0]), 1, 1)

        # ───────── Web Toolkit (HTML5 + CSS3 + JS + Components) ─────────
        SAFE_START = '\uE000'
        SAFE_END = '\uE001'
        web_state: Dict[str, Any] = {
            'title': 'sdev Web App',
            'lang': 'en',
            'dir': 'ltr',
            'body_attrs': {},
            'head': [],
            'stack': [[]],
            'name_stack': [],
            'css': [],
            'js': [],
            'module_js': [],
            'theme': 'plain',
            'utilities': False,
            'produced': False,
            'seq': 0,
        }
        self._web_state = web_state

        VOID_TAGS = {
            'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
            'link', 'meta', 'param', 'source', 'track', 'wbr',
        }
        ELEMENT_TAGS = [
            'div', 'span', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav',
            'figure', 'figcaption', 'address', 'hgroup', 'search', 'template', 'slot', 'noscript',
            'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'blockquote', 'pre', 'code',
            'em', 'strong', 'small', 'mark', 'cite', 'q', 'abbr', 'dfn', 'sub', 'sup',
            'b', 'i', 'u', 's', 'del', 'ins', 'kbd', 'samp', 'var', 'time',
            'ruby', 'rt', 'rp', 'bdi', 'bdo', 'wbr', 'data',
            'a', 'img', 'picture', 'source', 'video', 'audio', 'track', 'iframe', 'embed', 'object', 'param',
            'canvas', 'svg', 'map', 'area', 'math',
            'ul', 'ol', 'li', 'dl', 'dt', 'dd',
            'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption', 'colgroup', 'col',
            'form', 'input', 'textarea', 'button', 'select', 'option', 'optgroup',
            'label', 'fieldset', 'legend', 'datalist', 'output', 'progress', 'meter',
            'details', 'summary', 'dialog', 'menu',
            'hr', 'br',
        ]
        UNITLESS_CSS = {
            'opacity', 'z-index', 'line-height', 'font-weight', 'flex', 'flex-grow',
            'flex-shrink', 'order', 'scale', 'zoom', 'aspect-ratio', 'grid-column', 'grid-row',
        }

        def _mark_safe(h: str) -> str:
            clean = h.replace(SAFE_START, '').replace(SAFE_END, '')
            return f"{SAFE_START}{clean}{SAFE_END}"

        def _strip_safe(h: str) -> str:
            return h.replace(SAFE_START, '').replace(SAFE_END, '')

        def _esc_html(s: str) -> str:
            return (s.replace('&', '&amp;').replace('<', '&lt;')
                     .replace('>', '&gt;').replace('"', '&quot;').replace("'", '&#39;'))

        def _render_safe_text(s: str) -> str:
            if not s: return ''
            if SAFE_START not in s: return _esc_html(s)
            out = []
            i = 0
            while i < len(s):
                st = s.find(SAFE_START, i)
                if st == -1:
                    out.append(_esc_html(s[i:]))
                    break
                if st > i:
                    out.append(_esc_html(s[i:st]))
                en = s.find(SAFE_END, st + 1)
                if en == -1:
                    out.append(s[st + 1:])
                    break
                out.append(s[st + 1:en])
                i = en + 1
            return ''.join(out)

        def _esc_attr(s: str) -> str:
            return _strip_safe(s).replace('&', '&amp;').replace('"', '&quot;')

        def _css_prop(k: str) -> str:
            if k.startswith('--'): return k
            s1 = re.sub(r'([a-z0-9])([A-Z])', r'\1-\2', str(k))
            return s1.replace('_', '-').lower()

        def _css_val(prop: str, v: Any) -> str:
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                num_s = str(int(v)) if v == int(v) else str(v)
                if v == 0 or prop in UNITLESS_CSS or prop.startswith('--'):
                    return num_s
                return f"{num_s}px"
            return _strip_safe(_s(v))

        def _css_rule(selector: str, d: dict) -> str:
            decls = []
            nested = []
            for k, v in d.items():
                if v is None or v is False: continue
                if isinstance(v, dict):
                    ks = str(k)
                    if ks.startswith('@media') or ks.startswith('@supports'):
                        nested.append(f"{ks} {{\n{_css_rule(selector, v)}\n}}")
                    elif '&' in ks:
                        nested.append(_css_rule(ks.replace('&', selector), v))
                    else:
                        nested.append(_css_rule(f"{selector} {ks}", v))
                else:
                    p = _css_prop(str(k))
                    decls.append(f"  {p}: {_css_val(p, v)};")
            parts = []
            if decls:
                parts.append(f"{selector} {{\n" + "\n".join(decls) + "\n}")
            parts.extend(nested)
            return "\n\n".join(parts)

        def _is_callable(v: Any) -> bool:
            return isinstance(v, (SdevBuiltin, SdevUserFunc, SdevLambda, SdevBoundMethod, SdevAsyncFunc))

        def _ast_to_js(node: Any) -> str:
            if node is None: return 'null'
            if isinstance(node, NumberLiteral):
                return str(int(node.value)) if node.value == int(node.value) else str(node.value)
            if isinstance(node, StringLiteral):
                return json.dumps(node.value)
            if isinstance(node, BooleanLiteral):
                return 'true' if node.value else 'false'
            if isinstance(node, NullLiteral):
                return 'null'
            if isinstance(node, Identifier):
                return node.name
            if isinstance(node, BinaryExpr):
                op_map = {'equals': '===', 'differs': '!==', 'also': '&&', 'either': '||'}
                op = op_map.get(node.operator, node.operator)
                return f"({_ast_to_js(node.left)} {op} {_ast_to_js(node.right)})"
            if isinstance(node, UnaryExpr):
                op = '!' if node.operator == 'isnt' else node.operator
                return f"{op}({_ast_to_js(node.operand)})"
            if isinstance(node, CallExpr):
                args_js = [_ast_to_js(a) for a in node.args]
                if isinstance(node.callee, Identifier):
                    nm = node.callee.name
                    if nm in ('speak', 'say', 'print'): return f"console.log({', '.join(args_js)})"
                    if nm in ('str',):
                        empty_q = '""'
                        return f"String({args_js[0] if args_js else empty_q})"
                    if nm in ('num',): return f"Number({args_js[0] if args_js else '0'})"
                    if nm in ('dom_text', 'dom_set_text'): return f"$sdev.text({', '.join(args_js)})"
                    if nm in ('dom_html', 'dom_set_html'): return f"$sdev.html({', '.join(args_js)})"
                    if nm in ('dom_attr', 'dom_set_attr'): return f"$sdev.attr({', '.join(args_js)})"
                    if nm in ('dom_toggle_class',): return f"$sdev.toggleClass({', '.join(args_js)})"
                    if nm in ('state_get', 'uiget'): return f"$sdev.stateGet({', '.join(args_js)})"
                    if nm in ('state_set', 'uiset'): return f"$sdev.stateSet({', '.join(args_js)})"
                    if nm in ('clipboard_copy',): return f"$sdev.copy({', '.join(args_js)})"
                    if nm in ('toast', 'toast_notify'): return f"$sdev.toast({', '.join(args_js)})"
                return f"{_ast_to_js(node.callee)}({', '.join(args_js)})"
            if isinstance(node, LetStatement):
                return f"let {node.name} = {_ast_to_js(node.value)};"
            if isinstance(node, AssignStatement):
                return f"{node.name} = {_ast_to_js(node.value)};"
            if isinstance(node, IfStatement):
                s = f"if ({_ast_to_js(node.condition)}) {{\n{_ast_to_js(node.then_branch)}\n}}"
                if node.else_branch:
                    s += f" else {{\n{_ast_to_js(node.else_branch)}\n}}"
                return s
            if isinstance(node, WhileStatement):
                return f"while ({_ast_to_js(node.condition)}) {{\n{_ast_to_js(node.body)}\n}}"
            if isinstance(node, BlockStatement):
                return "\n".join(_ast_to_js(st) for st in node.statements)
            if isinstance(node, ExpressionStatement):
                return f"{_ast_to_js(node.expression)};"
            if isinstance(node, ReturnStatement):
                return f"return {_ast_to_js(node.value)};" if node.value else "return;"
            return ''

        def _compile_handler(h: Any) -> str:
            if isinstance(h, str): return h
            if isinstance(h, (SdevUserFunc, SdevLambda)):
                return _ast_to_js(h.body)
            return _s(h)

        def _render_attrs(attrs: Optional[dict], spec_id=None, spec_classes=None) -> str:
            merged = dict(attrs or {})
            if spec_id and 'id' not in merged:
                merged['id'] = spec_id
            cls_list = list(spec_classes or [])
            if 'class' in merged:
                c = merged.pop('class')
                if isinstance(c, list): cls_list.extend(str(x) for x in c if x)
                elif isinstance(c, dict): cls_list.extend(str(k) for k, v in c.items() if v)
                elif c: cls_list.append(str(c))
            if 'className' in merged:
                c = merged.pop('className')
                if c: cls_list.append(str(c))
            parts = []
            if merged.get('id') not in (None, False):
                parts.append(f'id="{_esc_attr(_s(merged.pop("id")))}"')
            final_cls = ' '.join(c.strip() for c in cls_list if c and c.strip())
            if final_cls:
                parts.append(f'class="{_esc_attr(final_cls)}"')
            for k, v in merged.items():
                if v is None or v is False or k in ('html', 'innerHTML', 'children', 'text'):
                    continue
                if k == 'style' and isinstance(v, dict):
                    st = '; '.join(f"{_css_prop(sk)}: {_css_val(_css_prop(sk), sv)}" for sk, sv in v.items() if sv not in (None, False))
                    if st: parts.append(f'style="{_esc_attr(st)}"')
                    continue
                if k in ('bind', 'bindText'):
                    parts.append(f'data-bind-text="{_esc_attr(_s(v))}"')
                    continue
                if k == 'bindValue':
                    parts.append(f'data-bind-value="{_esc_attr(_s(v))}"')
                    continue
                if str(k).startswith('on') and _is_callable(v):
                    web_state['seq'] += 1
                    fn_name = f"__sdev_h{web_state['seq']}"
                    body = _compile_handler(v)
                    web_state['js'].append(f"window.{fn_name} = function(event, el) {{ {body} }};")
                    parts.append(f'{k}="{fn_name}(event, this)"')
                    continue
                if v is True:
                    parts.append(str(k))
                else:
                    parts.append(f'{k}="{_esc_attr(_s(v))}"')
            return (' ' + ' '.join(parts)) if parts else ''

        def _parse_tag_spec(raw_spec: str):
            clean = raw_spec.strip()
            if '.' not in clean and '#' not in clean:
                return (clean or 'div', None, [])
            tokens = re.findall(r'[.#]?[^.#]+', clean)
            tag = 'div'
            tid = None
            classes = []
            for idx, tok in enumerate(tokens):
                if tok.startswith('#'): tid = tok[1:]
                elif tok.startswith('.'): classes.append(tok[1:])
                elif idx == 0: tag = tok
            return (tag, tid, classes)

        def _render_el_str(raw_spec: str, args: List[Any], line: int = 0) -> str:
            tag, tid, classes = _parse_tag_spec(raw_spec)
            text = ''
            raw_html_inner = None
            attrs: Dict[str, Any] = {}
            children_fn = None
            children_list = None

            if tag == 'a' and len(args) >= 2 and isinstance(args[0], str) and isinstance(args[1], str):
                text = args[0]
                attrs['href'] = args[1]
                if len(args) > 2 and isinstance(args[2], dict): attrs.update(args[2])
                if len(args) > 3 and _is_callable(args[3]): children_fn = args[3]
            elif tag == 'img' and len(args) >= 1 and isinstance(args[0], str):
                attrs['src'] = args[0]
                if len(args) > 1 and isinstance(args[1], str): attrs['alt'] = args[1]
                elif len(args) > 1 and isinstance(args[1], dict): attrs.update(args[1])
                if len(args) > 2 and isinstance(args[2], dict): attrs.update(args[2])
            elif tag == 'button' and len(args) >= 2 and isinstance(args[0], str) and _is_callable(args[1]):
                text = args[0]
                attrs['onclick'] = args[1]
                if len(args) > 2 and isinstance(args[2], dict): attrs.update(args[2])
            else:
                for a in args:
                    if a is None: continue
                    if _is_callable(a): children_fn = a
                    elif isinstance(a, list): children_list = a
                    elif isinstance(a, dict): attrs.update(a)
                    else: text += (' ' if text else '') + _s(a)

            if isinstance(attrs.get('html'), str): raw_html_inner = attrs['html']
            elif isinstance(attrs.get('innerHTML'), str): raw_html_inner = attrs['innerHTML']
            if isinstance(attrs.get('text'), str) and not text: text = attrs['text']

            attr_str = _render_attrs(attrs, tid, classes)
            if tag in VOID_TAGS:
                return f"<{tag}{attr_str}>"

            inner = ''
            if raw_html_inner is not None:
                inner += _strip_safe(raw_html_inner)
            elif text:
                inner += _render_safe_text(text)

            if children_list is not None:
                for item in children_list:
                    if item is None or item is False: continue
                    s = _s(item)
                    if tag in ('ul', 'ol') and SAFE_START not in s and not s.strip().startswith('<li'):
                        inner += f"<li>{_render_safe_text(s)}</li>"
                    elif tag == 'tr' and SAFE_START not in s and not s.strip().startswith('<t'):
                        inner += f"<td>{_render_safe_text(s)}</td>"
                    elif tag == 'select' and SAFE_START not in s and not s.strip().startswith('<option'):
                        inner += f'<option value="{_esc_attr(s)}">{_esc_html(s)}</option>'
                    else:
                        inner += _render_safe_text(s)

            if children_fn is not None:
                web_state['stack'].append([])
                ret = self._call_function(children_fn, [], line)
                emitted = ''.join(web_state['stack'].pop())
                if emitted: inner += emitted
                elif isinstance(ret, str): inner += _render_safe_text(ret)

            return f"<{tag}{attr_str}>{inner}</{tag}>"

        def _emit_el(raw_spec: str, args: List[Any], line: int = 0) -> str:
            h = _render_el_str(raw_spec, args, line)
            web_state['stack'][-1].append(_strip_safe(h))
            web_state['produced'] = True
            return _mark_safe(h)

        def _open_el(raw_spec: str, args: List[Any], line: int = 0):
            tag, tid, classes = _parse_tag_spec(raw_spec)
            attrs = {}
            for a in args:
                if isinstance(a, dict): attrs.update(a)
                elif _is_callable(a):
                    _emit_el(raw_spec, args, line)
                    return None
            web_state['stack'][-1].append(f"<{tag}{_render_attrs(attrs, tid, classes)}>")
            web_state['stack'].append([])
            web_state['name_stack'].append(tag)
            web_state['produced'] = True
            return None

        def _close_el():
            if len(web_state['stack']) <= 1 or not web_state['name_stack']:
                return None
            tag = web_state['name_stack'].pop()
            inner = ''.join(web_state['stack'].pop())
            web_state['stack'][-1].append(inner + f"</{tag}>")
            web_state['produced'] = True
            return None

        def _render_web_doc() -> str:
            body = _strip_safe(''.join(web_state['stack'][0]) if web_state['stack'] else '')
            css = '\n\n'.join(web_state['css'])
            js = '\n\n'.join(web_state['js'])
            head = '\n'.join(web_state['head'])
            lang = _esc_attr(web_state.get('lang') or 'en')
            return (
                f"<!DOCTYPE html>\n<html lang=\"{lang}\">\n<head>\n"
                f"<meta charset=\"UTF-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\">\n"
                f"<title>{_esc_html(web_state['title'])}</title>\n{head}\n"
                f"<style>\n*, *::before, *::after {{ box-sizing: border-box; }}\n{css}\n</style>\n</head>\n"
                f"<body>\n{body}\n<script>\n{js}\n</script>\n</body>\n</html>"
            )

        def _web_page(args, line=0):
            opts = args[1] if (len(args) > 1 and isinstance(args[1], dict)) else (args[0] if (args and isinstance(args[0], dict)) else {})
            web_state['title'] = args[0] if (args and isinstance(args[0], str)) else _s(opts.get('title'), 'sdev Web App')
            web_state['lang'] = _s(opts.get('lang'), 'en')
            web_state['head'] = []
            web_state['stack'] = [[]]
            web_state['name_stack'] = []
            web_state['css'] = []
            web_state['js'] = []
            web_state['module_js'] = []
            web_state['theme'] = _s(opts.get('theme'), 'plain')
            web_state['produced'] = True
            return None
        builtins['page'] = SdevBuiltin('page', _web_page, 0, 2)

        def _web_endpage(args, line=0):
            while web_state['name_stack']:
                _close_el()
            web_state['produced'] = True
            return _render_web_doc()
        builtins['endpage'] = SdevBuiltin('endpage', _web_endpage, 0, 0)

        orig_title = builtins.get('title')
        def _web_title(args, line=0):
            raw_t = _s(args[0] if args else web_state['title'])
            if web_state['produced']:
                web_state['title'] = raw_t
            if orig_title:
                return orig_title.func(args, line)
            return raw_t.title()
        builtins['title'] = SdevBuiltin('title', _web_title, 1, 1)
        builtins['page_title'] = SdevBuiltin('page_title', lambda a, l=0: (web_state.__setitem__('title', _s(a[0] if a else '')), web_state.__setitem__('produced', True), web_state['title'])[2], 1, 1)
        builtins['html_lang'] = SdevBuiltin('html_lang', lambda a, l=0: (web_state.__setitem__('lang', _s(a[0] if a else 'en')), None)[1], 1, 2)
        builtins['body_class'] = SdevBuiltin('body_class', lambda a, l=0: None, 1, 1)
        builtins['body_attr'] = SdevBuiltin('body_attr', lambda a, l=0: None, 1, 2)

        def _web_meta(args, line=0):
            attrs = args[0] if (args and isinstance(args[0], dict)) else ({'name': _s(args[0]), 'content': _s(args[1])} if len(args) >= 2 else {})
            web_state['head'].append(f"<meta{_render_attrs(attrs)}>")
            web_state['produced'] = True
            return None
        builtins['meta'] = SdevBuiltin('meta', _web_meta, 1, 2)

        def _web_link(args, line=0):
            attrs = args[0] if (args and isinstance(args[0], dict)) else {'rel': _s(args[0] if args else ''), 'href': _s(args[1] if len(args) > 1 else '')}
            web_state['head'].append(f"<link{_render_attrs(attrs)}>")
            web_state['produced'] = True
            return None
        builtins['link'] = SdevBuiltin('link', _web_link, 1, 2)
        builtins['stylesheet'] = SdevBuiltin('stylesheet', lambda a, l=0: (web_state['head'].append(f'<link rel="stylesheet" href="{_esc_attr(_s(a[0] if a else ""))}">'), web_state.__setitem__('produced', True), None)[2], 1, 1)
        builtins['favicon'] = SdevBuiltin('favicon', lambda a, l=0: (web_state['head'].append(f'<link rel="icon" href="{_esc_attr(_s(a[0] if a else ""))}">'), web_state.__setitem__('produced', True), None)[2], 1, 2)
        builtins['google_font'] = SdevBuiltin('google_font', lambda a, l=0: (web_state['head'].append(f'<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family={_esc_attr(_s(a[0] if a else "Inter"))}&display=swap">'), web_state.__setitem__('produced', True), None)[2], 1, 2)
        builtins['seo'] = SdevBuiltin('seo', lambda a, l=0: (web_state['head'].append(f'<meta property="og:title" content="{_esc_attr(_s((a[0] if isinstance(a[0], dict) else {}).get("title", web_state["title"])))}">'), web_state.__setitem__('produced', True), None)[2], 1, 2)
        builtins['external_script'] = SdevBuiltin('external_script', lambda a, l=0: (web_state['head'].append(f'<script src="{_esc_attr(_s(a[0] if a else ""))}"></script>'), web_state.__setitem__('produced', True), None)[2], 1, 2)
        builtins['import_map'] = SdevBuiltin('import_map', lambda a, l=0: (web_state['head'].append(f'<script type="importmap">{json.dumps({"imports": a[0] if (a and isinstance(a[0], dict)) else {}})}</script>'), web_state.__setitem__('produced', True), None)[2], 1, 1)
        builtins['head_raw'] = SdevBuiltin('head_raw', lambda a, l=0: (web_state['head'].append(_strip_safe(_s(a[0] if a else ''))), web_state.__setitem__('produced', True), None)[2], 1, 1)

        builtins['tag'] = SdevBuiltin('tag', lambda a, l=0: _emit_el(_s(a[0] if a else 'div'), a[1:], l), 1, 5)
        builtins['el'] = SdevBuiltin('el', lambda a, l=0: _mark_safe(_render_el_str(_s(a[0] if a else 'span'), a[1:], l)), 1, 5)
        builtins['raw'] = SdevBuiltin('raw', lambda a, l=0: _mark_safe(_s(a[0] if a else '')), 1, 1)
        builtins['text_node'] = SdevBuiltin('text_node', lambda a, l=0: (web_state['stack'][-1].append(_render_safe_text(_s(a[0] if a else ''))), web_state.__setitem__('produced', True), None)[2], 1, 1)
        builtins['comment_html'] = SdevBuiltin('comment_html', lambda a, l=0: (web_state['stack'][-1].append(f"<!-- {_s(a[0] if a else '')} -->"), web_state.__setitem__('produced', True), None)[2], 1, 1)
        builtins['markdown'] = SdevBuiltin('markdown', lambda a, l=0: _emit_el('div', [{'class': 'prose'}, _s(a[0] if a else '')], l), 1, 2)
        builtins['md_html'] = SdevBuiltin('md_html', lambda a, l=0: _mark_safe(f"<p>{_esc_html(_s(a[0] if a else ''))}</p>"), 1, 1)
        builtins['open'] = SdevBuiltin('open', lambda a, l=0: _open_el(_s(a[0] if a else 'div'), a[1:], l), 1, 4)
        builtins['close'] = SdevBuiltin('close', lambda a, l=0: _close_el(), 0, 1)

        def _web_icon(args, line=0):
            nm = _s(args[0] if args else 'sparkles')
            svg = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" data-icon="{_esc_attr(nm)}"></svg>'
            web_state['stack'][-1].append(svg)
            web_state['produced'] = True
            return _mark_safe(svg)
        builtins['icon'] = SdevBuiltin('icon', _web_icon, 1, 2)
        builtins['inline_icon'] = SdevBuiltin('inline_icon', lambda a, l=0: _mark_safe(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="18" height="18" data-icon="{_esc_attr(_s(a[0] if a else "sparkles"))}"></svg>'), 1, 2)
        builtins['svg_path'] = SdevBuiltin('svg_path', lambda a, l=0: _emit_el('path', [{'d': _s(a[0] if a else ''), **(a[1] if len(a) > 1 and isinstance(a[1], dict) else {})}], l), 1, 2)
        builtins['svg_circle'] = SdevBuiltin('svg_circle', lambda a, l=0: _emit_el('circle', [{'cx': a[0] if a else 12, 'cy': a[1] if len(a)>1 else 12, 'r': a[2] if len(a)>2 else 10}], l), 0, 4)
        builtins['svg_rect'] = SdevBuiltin('svg_rect', lambda a, l=0: _emit_el('rect', [{'x': a[0] if a else 0, 'y': a[1] if len(a)>1 else 0, 'width': a[2] if len(a)>2 else 24, 'height': a[3] if len(a)>3 else 24}], l), 0, 5)
        builtins['svg_line'] = SdevBuiltin('svg_line', lambda a, l=0: _emit_el('line', [{'x1': a[0] if a else 0, 'y1': a[1] if len(a)>1 else 0, 'x2': a[2] if len(a)>2 else 24, 'y2': a[3] if len(a)>3 else 24}], l), 0, 5)
        builtins['svg_polygon'] = SdevBuiltin('svg_polygon', lambda a, l=0: _emit_el('polygon', [{'points': _s(a[0] if a else '')}], l), 1, 2)
        builtins['svg_text'] = SdevBuiltin('svg_text', lambda a, l=0: _emit_el('text', [_s(a[0] if a else '')], l), 1, 4)
        builtins['svg_g'] = SdevBuiltin('svg_g', lambda a, l=0: _emit_el('g', a, l), 0, 3)

        def _web_style(args, line=0):
            if len(args) == 1 and isinstance(args[0], str):
                web_state['css'].append(args[0])
            elif len(args) == 1 and isinstance(args[0], dict):
                for sel, rules in args[0].items():
                    if isinstance(rules, dict): web_state['css'].append(_css_rule(str(sel), rules))
            else:
                sel = _s(args[0] if args else '*')
                d = args[1] if (len(args) > 1 and isinstance(args[1], dict)) else {}
                web_state['css'].append(_css_rule(sel, d))
            web_state['produced'] = True
            return None
        builtins['style'] = SdevBuiltin('style', _web_style, 1, 2)
        builtins['styles'] = SdevBuiltin('styles', lambda a, l=0: _web_style(a, l), 1, 1)

        def _web_css_vars(args, line=0):
            vs = args[0] if (args and isinstance(args[0], dict)) else {}
            sel = _s(args[1] if len(args) > 1 else ':root')
            decls = '\n'.join(f"  {k if str(k).startswith('--') else '--' + _css_prop(str(k))}: {_s(v)};" for k, v in vs.items())
            web_state['css'].append(f"{sel} {{\n{decls}\n}}")
            web_state['produced'] = True
            return None
        builtins['css_vars'] = SdevBuiltin('css_vars', _web_css_vars, 1, 2)
        builtins['css_var'] = SdevBuiltin('css_var', lambda a, l=0: f"var({a[0] if str(a[0]).startswith('--') else '--' + _css_prop(str(a[0]))}{', ' + _s(a[1]) if len(a) > 1 else ''})", 1, 2)

        def _web_media(args, line=0):
            q = _s(args[0] if args else 'md')
            aliases = {'mobile': '(max-width: 767px)', 'tablet': '(max-width: 1023px)', 'desktop': '(min-width: 1024px)', 'reduced-motion': '(prefers-reduced-motion: reduce)'}
            rq = aliases.get(q, q if q.startswith('(') else f"({q})")
            body_arg = args[1] if len(args) > 1 else {}
            if isinstance(body_arg, dict):
                inner = '\n'.join(_css_rule(str(k), v) for k, v in body_arg.items() if isinstance(v, dict))
                web_state['css'].append(f"@media {rq} {{\n{inner}\n}}")
            elif _is_callable(body_arg):
                prev = len(web_state['css'])
                self._call_function(body_arg, [], line)
                cap = '\n'.join(web_state['css'][prev:])
                del web_state['css'][prev:]
                web_state['css'].append(f"@media {rq} {{\n{cap}\n}}")
            web_state['produced'] = True
            return None
        builtins['media'] = SdevBuiltin('media', _web_media, 2, 2)

        def _web_keyframes(args, line=0):
            nm = _s(args[0] if args else 'kf')
            steps = args[1] if (len(args) > 1 and isinstance(args[1], dict)) else {}
            lines_kf = []
            for st_k, st_v in steps.items():
                if isinstance(st_v, dict):
                    decls = '; '.join(f"{_css_prop(p)}: {_css_val(_css_prop(p), pv)}" for p, pv in st_v.items())
                    lines_kf.append(f"  {st_k} {{ {decls} }}")
            web_state['css'].append(f"@keyframes {nm} {{\n" + "\n".join(lines_kf) + "\n}")
            web_state['produced'] = True
            return None
        builtins['keyframes'] = SdevBuiltin('keyframes', _web_keyframes, 2, 2)
        builtins['font_face'] = SdevBuiltin('font_face', lambda a, l=0: (web_state['css'].append(f'@font-face {{ font-family: "{_esc_attr(_s(a[0]))}"; src: url("{_esc_attr(_s(a[1]))}"); }}'), web_state.__setitem__('produced', True), None)[2], 2, 3)
        builtins['theme'] = SdevBuiltin('theme', lambda a, l=0: (web_state.__setitem__('theme', _s(a[0] if a else 'sdev-dark')), web_state.__setitem__('utilities', True), web_state.__setitem__('produced', True), None)[3], 1, 2)
        builtins['use_utilities'] = SdevBuiltin('use_utilities', lambda a, l=0: (web_state.__setitem__('utilities', True), web_state.__setitem__('produced', True), None)[2], 0, 0)

        builtins['sdev_to_js'] = SdevBuiltin('sdev_to_js', lambda a, l=0: _compile_handler(a[0] if a else ''), 1, 1)
        builtins['script'] = SdevBuiltin('script', lambda a, l=0: (web_state['js'].append(_compile_handler(a[0] if a else '')), web_state.__setitem__('produced', True), None)[2], 1, 2)
        builtins['script_module'] = SdevBuiltin('script_module', lambda a, l=0: (web_state['module_js'].append(_compile_handler(a[0] if a else '')), web_state.__setitem__('produced', True), None)[2], 1, 1)

        def _web_client_fn(args, line=0):
            nm = _s(args[0] if args else 'fn')
            if len(args) >= 3 and isinstance(args[1], str) and isinstance(args[2], str):
                params = args[1]
                body = _compile_handler(args[2])
            else:
                fn_obj = args[1] if len(args) > 1 else args[0]
                params = ', '.join(fn_obj.params) if isinstance(fn_obj, (SdevUserFunc, SdevLambda)) else ''
                body = _compile_handler(fn_obj)
            web_state['js'].append(f"function {nm}({params}) {{\n{body}\n}}\nwindow.{nm} = {nm};")
            web_state['produced'] = True
            return None
        builtins['client_fn'] = SdevBuiltin('client_fn', _web_client_fn, 1, 3)

        builtins['onclick'] = SdevBuiltin('onclick', lambda a, l=0: (web_state['js'].append(f"document.querySelectorAll({json.dumps(_s(a[0]))}).forEach(el => el.addEventListener('click', (event) => {{ {_compile_handler(a[1])} }}));"), web_state.__setitem__('produced', True), None)[2], 2, 2)
        builtins['on'] = SdevBuiltin('on', lambda a, l=0: (web_state['js'].append(f"document.querySelectorAll({json.dumps(_s(a[1]))}).forEach(el => el.addEventListener({json.dumps(_s(a[0]))}, (event) => {{ {_compile_handler(a[2])} }}));"), web_state.__setitem__('produced', True), None)[2], 3, 4)
        builtins['on_ready'] = SdevBuiltin('on_ready', lambda a, l=0: (web_state['js'].append(_compile_handler(a[0] if a else '')), web_state.__setitem__('produced', True), None)[2], 1, 1)
        builtins['on_scroll'] = SdevBuiltin('on_scroll', lambda a, l=0: (web_state['js'].append(f"window.addEventListener('scroll', () => {{ {_compile_handler(a[0] if a else '')} }}, {{ passive: true }});"), web_state.__setitem__('produced', True), None)[2], 1, 1)
        builtins['on_intersect'] = SdevBuiltin('on_intersect', lambda a, l=0: (web_state['js'].append(f"/* on_intersect({_s(a[0] if a else '.reveal')}) */"), web_state.__setitem__('produced', True), None)[2], 1, 3)
        builtins['on_keydown'] = SdevBuiltin('on_keydown', lambda a, l=0: (web_state['js'].append(f"window.addEventListener('keydown', (event) => {{ {_compile_handler(a[-1] if a else '')} }});"), web_state.__setitem__('produced', True), None)[2], 1, 2)
        builtins['set_interval'] = SdevBuiltin('set_interval', lambda a, l=0: (web_state['js'].append(f"setInterval(() => {{ {_compile_handler(a[0])} }}, {a[1] if len(a)>1 else 1000});"), web_state.__setitem__('produced', True), None)[2], 1, 2)
        builtins['set_timeout'] = SdevBuiltin('set_timeout', lambda a, l=0: (web_state['js'].append(f"setTimeout(() => {{ {_compile_handler(a[0])} }}, {a[1] if len(a)>1 else 500});"), web_state.__setitem__('produced', True), None)[2], 1, 2)

        builtins['web_state'] = SdevBuiltin('web_state', lambda a, l=0: (web_state['js'].insert(0, f"window.$sdev && window.$sdev.initState({json.dumps(a[0] if (a and isinstance(a[0], dict)) else {})});"), web_state.__setitem__('produced', True), a[0] if a else {})[2], 1, 1)
        builtins['state_set'] = SdevBuiltin('state_set', lambda a, l=0: (web_state['js'].append(f"window.$sdev && window.$sdev.stateSet({json.dumps(_s(a[0]))}, {json.dumps(a[1] if len(a)>1 else None)});"), None)[1], 2, 2)
        builtins['state_get'] = SdevBuiltin('state_get', lambda a, l=0: a[1] if len(a) > 1 else None, 1, 2)

        for dom_nm in ('dom_get', 'dom_query', 'dom_get_all', 'dom_query_all', 'dom_text', 'dom_set_text', 'dom_html', 'dom_set_html', 'dom_val', 'dom_value', 'dom_set_val', 'dom_attr', 'dom_set_attr', 'dom_style', 'dom_css_var', 'dom_add_class', 'dom_remove_class', 'dom_toggle_class', 'dom_has_class', 'dom_show', 'dom_hide', 'dom_toggle', 'dom_append', 'dom_remove', 'dom_scroll_to', 'clipboard_copy', 'storage_get', 'storage_set', 'storage_remove', 'fetch_json', 'navigate_route', 'toast', 'toast_notify', 'open_modal', 'close_modal'):
            builtins[dom_nm] = SdevBuiltin(dom_nm, lambda a, l=0, _n=dom_nm: (web_state['js'].append(f"/* {_n}({', '.join(json.dumps(x) for x in a)}) */"), None)[1], 0, 5)

        builtins['scroll_driver'] = SdevBuiltin('scroll_driver', lambda a, l=0: (web_state['js'].append("/* scroll_driver */"), web_state.__setitem__('produced', True), None)[2], 0, 1)
        builtins['scroll_reveal'] = SdevBuiltin('scroll_reveal', lambda a, l=0: (web_state['js'].append("/* scroll_reveal */"), web_state.__setitem__('produced', True), None)[2], 0, 3)
        builtins['count_up'] = SdevBuiltin('count_up', lambda a, l=0: (web_state['js'].append("/* count_up */"), web_state.__setitem__('produced', True), None)[2], 0, 2)
        builtins['pointer_spotlight'] = SdevBuiltin('pointer_spotlight', lambda a, l=0: (web_state['js'].append("/* pointer_spotlight */"), web_state.__setitem__('produced', True), None)[2], 0, 1)
        builtins['hero_demo_widget'] = SdevBuiltin('hero_demo_widget', lambda a, l=0: _emit_el('div', [{'class': 'hero-demo', 'id': 'sdev-hero-demo'}], l), 0, 2)
        builtins['compiler_scene_3d'] = SdevBuiltin('compiler_scene_3d', lambda a, l=0: _emit_el('section', [{'id': 'how', 'class': 'how'}], l), 0, 3)
        builtins['three_scene'] = builtins['compiler_scene_3d']
        builtins['sdev_playground'] = SdevBuiltin('sdev_playground', lambda a, l=0: _emit_el('section', [{'id': 'playground', 'class': 'home-playground'}], l), 0, 1)
        builtins['canvas_2d'] = SdevBuiltin('canvas_2d', lambda a, l=0: _emit_el('canvas', [{'id': _s(a[0] if a else 'canvas'), 'width': a[1] if len(a)>1 else 400, 'height': a[2] if len(a)>2 else 300}], l), 1, 4)

        builtins['route'] = SdevBuiltin('route', lambda a, l=0: _emit_el('div', [{'data-route-view': _s(a[0] if a else '/')}, *(a[1:])], l), 1, 3)
        builtins['open_route'] = SdevBuiltin('open_route', lambda a, l=0: _open_el('div', [{'data-route-view': _s(a[0] if a else '/')}], l), 1, 2)
        builtins['end_route'] = SdevBuiltin('end_route', lambda a, l=0: _close_el(), 0, 0)
        builtins['router_link'] = SdevBuiltin('router_link', lambda a, l=0: _emit_el('a', [_s(a[1] if len(a)>1 else ''), {'href': _s(a[0] if a else '/'), 'data-route': _s(a[0] if a else '/')}], l), 1, 3)

        def _web_navbar(args, line=0):
            brand = args[0] if args else 'sdev'
            brand_name = _s(brand.get('name', 'sdev')) if isinstance(brand, dict) else _s(brand, 'sdev')
            extra_fn = args[2] if (len(args) > 2 and _is_callable(args[2])) else None
            return _emit_el('header', [{'class': 'site-nav'}, brand_name, extra_fn], line)
        builtins['navbar'] = SdevBuiltin('navbar', _web_navbar, 1, 4)

        def _web_hero(args, line=0):
            if args and isinstance(args[0], str) and len(args) >= 4:
                return _emit_el('section', [{'class': 'hero'}, _s(args[0]), _s(args[1]), _s(args[2]), _s(args[3]), _s(args[4] if len(args)>4 else '')], line)
            opts = args[0] if (args and isinstance(args[0], dict)) else {}
            t = _s(opts.get('title', 'Write in plain words.'))
            hl = _s(opts.get('highlight', ''))
            sub = _s(opts.get('subtitle', ''))
            return _emit_el('section', [{'class': 'hero'}, f"{t} {hl} {sub}".strip()], line)
        builtins['hero_section'] = SdevBuiltin('hero_section', _web_hero, 1, 5)

        builtins['stat_band'] = SdevBuiltin('stat_band', lambda a, l=0: _emit_el('div', [{'class': 'stats-band'}], l), 1, 2)
        builtins['bento_grid'] = SdevBuiltin('bento_grid', lambda a, l=0: _emit_el('div', [{'class': 'bento-grid'}, *a], l), 0, 2)
        builtins['feature_card'] = SdevBuiltin('feature_card', lambda a, l=0: _emit_el('article', [{'class': 'feature reveal'}, *a], l), 1, 5)
        builtins['code_card'] = SdevBuiltin('code_card', lambda a, l=0: _emit_el('div', [{'class': 'code-card'}, _s(a[0] if a else ''), _s(a[1] if len(a)>1 else '')], l), 1, 3)
        builtins['tabs_component'] = SdevBuiltin('tabs_component', lambda a, l=0: _emit_el('div', [{'data-tabs': True}], l), 1, 2)
        builtins['accordion'] = SdevBuiltin('accordion', lambda a, l=0: _emit_el('div', [{'data-accordion': True}], l), 1, 2)
        builtins['modal_dialog'] = SdevBuiltin('modal_dialog', lambda a, l=0: _emit_el('div', [{'class': 'modal-backdrop', 'id': _s(a[0] if a else 'modal')}], l), 1, 3)
        builtins['data_table'] = SdevBuiltin('data_table', lambda a, l=0: _emit_el('table', [{'class': 'data-table'}], l), 1, 3)
        builtins['form_field'] = SdevBuiltin('form_field', lambda a, l=0: _emit_el('div', [{'class': 'form-field'}, _s(a[0] if a else '')], l), 1, 4)
        builtins['footer_section'] = SdevBuiltin('footer_section', lambda a, l=0: _emit_el('footer', [{'class': 'site-footer'}, _s(a[-1] if a else '')], l), 1, 4)

        builtins['web_meta'] = SdevBuiltin('web_meta', lambda a, l=0: (web_state['head'].append(f'<meta name="description" content="{_esc_attr(_s(a[0] if a else ""))}">'), web_state.__setitem__('produced', True), None)[2], 1, 2)
        builtins['web_icon_svg'] = SdevBuiltin('web_icon_svg', lambda a, l=0: _mark_safe(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="{_esc_attr(_s(a[1] if len(a)>1 else "sdev-icon"))}" data-icon="{_esc_attr(_s(a[0] if a else "sparkles"))}"></svg>'), 1, 2)
        builtins['hero_demo_html'] = SdevBuiltin('hero_demo_html', lambda a, l=0: _mark_safe('<div id="sdev-hero-demo"></div>'), 0, 1)
        builtins['feature_card_html'] = SdevBuiltin('feature_card_html', lambda a, l=0: _mark_safe(f'<div class="bento reveal"><h3>{_esc_html(_s(a[0] if a else ""))}</h3></div>'), 1, 5)
        builtins['stat_card_html'] = SdevBuiltin('stat_card_html', lambda a, l=0: _mark_safe(f'<div data-count="{_esc_attr(_s(a[0] if a else ""))}">{_esc_html(_s(a[1] if len(a)>1 else ""))}</div>'), 1, 3)
        builtins['code_card_html'] = SdevBuiltin('code_card_html', lambda a, l=0: _mark_safe(f'<div class="code-card"><pre><code>{_esc_html(_s(a[1] if len(a)>1 else ""))}</code></pre></div>'), 1, 2)
        builtins['route_view'] = SdevBuiltin('route_view', lambda a, l=0: _emit_el('div', [{'data-route-view': _s(a[0] if a else '/')}, _mark_safe(_s(a[2] if len(a)>2 else ''))], l), 1, 3)
        builtins['a_html'] = SdevBuiltin('a_html', lambda a, l=0: _mark_safe(_render_el_str('a', [a[0] if a else '', _s(a[1] if len(a)>1 else '#'), a[2] if len(a)>2 else {}], l)), 1, 3)
        builtins['a_link'] = SdevBuiltin('a_link', lambda a, l=0: _emit_el('a', [a[0] if a else '', _s(a[1] if len(a)>1 else '#'), a[2] if len(a)>2 else {}], l), 1, 3)
        builtins['btn_html'] = SdevBuiltin('btn_html', lambda a, l=0: _mark_safe(_render_el_str('button', [a[0] if a else '', a[1] if len(a)>1 else {}], l)), 1, 2)
        builtins['btn'] = SdevBuiltin('btn', lambda a, l=0: _emit_el('button', [a[0] if a else '', a[1] if len(a)>1 else {}], l), 1, 2)
        builtins['li_html'] = SdevBuiltin('li_html', lambda a, l=0: _mark_safe(_render_el_str('li', a, l)), 1, 2)
        builtins['li_el'] = SdevBuiltin('li_el', lambda a, l=0: _emit_el('li', a, l), 1, 2)
        builtins['ul_list'] = SdevBuiltin('ul_list', lambda a, l=0: _emit_el('ul', [a[1] if len(a)>1 else {}, a[0] if a else []], l), 1, 2)
        builtins['ol_list'] = SdevBuiltin('ol_list', lambda a, l=0: _emit_el('ol', [a[1] if len(a)>1 else {}, a[0] if a else []], l), 1, 2)
        builtins['hr_el'] = SdevBuiltin('hr_el', lambda a, l=0: _emit_el('hr', [], l), 0, 1)
        builtins['br_el'] = SdevBuiltin('br_el', lambda a, l=0: _mark_safe('<br>'), 0, 1)
        builtins['img_el'] = SdevBuiltin('img_el', lambda a, l=0: _emit_el('img', a, l), 1, 3)
        builtins['input_el'] = SdevBuiltin('input_el', lambda a, l=0: _emit_el('input', [{'type': _s(a[0] if a else 'text')}], l), 0, 3)
        builtins['textarea_el'] = SdevBuiltin('textarea_el', lambda a, l=0: _emit_el('textarea', [a[1] if len(a)>1 else {}], l), 0, 2)
        builtins['label_el'] = SdevBuiltin('label_el', lambda a, l=0: _emit_el('label', [a[0] if a else '', a[2] if len(a)>2 else {}], l), 1, 3)
        builtins['option_el'] = SdevBuiltin('option_el', lambda a, l=0: _emit_el('option', [a[0] if a else '', {'value': _s(a[1] if len(a)>1 else '')}], l), 1, 3)
        builtins['header_el'] = SdevBuiltin('header_el', lambda a, l=0: _emit_el('header', a, l), 1, 2)
        builtins['footer_el'] = SdevBuiltin('footer_el', lambda a, l=0: _emit_el('footer', a, l), 1, 2)
        builtins['nav_el'] = SdevBuiltin('nav_el', lambda a, l=0: _emit_el('nav', a, l), 1, 2)
        builtins['code_el'] = SdevBuiltin('code_el', lambda a, l=0: _emit_el('code', a, l), 1, 2)
        builtins['pre_el'] = SdevBuiltin('pre_el', lambda a, l=0: _emit_el('pre', a, l), 1, 2)
        builtins['style_nested'] = SdevBuiltin('style_nested', lambda a, l=0: (web_state['css'].append(_css_rule(f"{_s(a[0])} {_s(a[1])}", a[2] if len(a)>2 and isinstance(a[2], dict) else {})), web_state.__setitem__('produced', True), None)[2], 3, 3)
        builtins['media_style'] = SdevBuiltin('media_style', lambda a, l=0: (web_state['css'].append(f"@media {_s(a[0])} {{ {_css_rule(_s(a[1]), a[2] if len(a)>2 and isinstance(a[2], dict) else {})} }}"), web_state.__setitem__('produced', True), None)[2], 3, 3)
        builtins['script_raw'] = SdevBuiltin('script_raw', lambda a, l=0: (web_state['js'].append(_s(a[0] if a else '')), web_state.__setitem__('produced', True), None)[2], 1, 1)
        builtins['script_sdev'] = SdevBuiltin('script_sdev', lambda a, l=0: (web_state['js'].append(_compile_handler(a[0] if a else '')), web_state.__setitem__('produced', True), None)[2], 1, 1)
        builtins['web_state_init'] = SdevBuiltin('web_state_init', lambda a, l=0: None, 2, 2)
        builtins['web_emit'] = SdevBuiltin('web_emit', lambda a, l=0: (web_state['stack'][-1].append(_strip_safe(_s(a[0] if a else ''))), web_state.__setitem__('produced', True), None)[2], 1, 1)
        builtins['web_el'] = SdevBuiltin('web_el', lambda a, l=0: _mark_safe(_render_el_str(_s(a[0] if a else 'div'), [a[1] if len(a)>1 else '', a[2] if len(a)>2 else {}], l)), 1, 3)
        builtins['web_el_raw'] = SdevBuiltin('web_el_raw', lambda a, l=0: _mark_safe(_render_el_str(_s(a[0] if a else 'div'), [{**(a[2] if len(a)>2 and isinstance(a[2], dict) else {}), 'html': _s(a[1] if len(a)>1 else '')}], l)), 1, 3)
        builtins['web_void_el'] = SdevBuiltin('web_void_el', lambda a, l=0: _mark_safe(_render_el_str(_s(a[0] if a else 'br'), [a[1] if len(a)>1 else {}], l)), 1, 2)
        builtins['web_tag_emmet'] = SdevBuiltin('web_tag_emmet', lambda a, l=0: _mark_safe(_render_el_str(_s(a[0] if a else 'div'), [a[1] if len(a)>1 else '', a[2] if len(a)>2 else {}], l)), 1, 3)

        builtins['raw_html'] = SdevBuiltin('raw_html', lambda a, l=0: (web_state['stack'][-1].append(_s(a[0] if a else '')), web_state.__setitem__('produced', True), None)[2], 1, 1)
        builtins['raw_css'] = SdevBuiltin('raw_css', lambda a, l=0: (web_state['css'].append(_s(a[0] if a else '')), web_state.__setitem__('produced', True), None)[2], 1, 1)
        builtins['raw_js'] = SdevBuiltin('raw_js', lambda a, l=0: (web_state['js'].append(_s(a[0] if a else '')), web_state.__setitem__('produced', True), None)[2], 1, 1)

        builtins['render_html'] = SdevBuiltin('render_html', lambda a, l=0: _render_web_doc(), 0, 0)
        builtins['get_html'] = SdevBuiltin('get_html', lambda a, l=0: _render_web_doc(), 0, 0)
        builtins['get_body_html'] = SdevBuiltin('get_body_html', lambda a, l=0: _strip_safe(''.join(web_state['stack'][0])), 0, 0)
        builtins['get_css'] = SdevBuiltin('get_css', lambda a, l=0: '\n\n'.join(web_state['css']), 0, 0)
        builtins['get_js'] = SdevBuiltin('get_js', lambda a, l=0: '\n\n'.join(web_state['js']), 0, 0)

        def _web_save_html(args, line=0):
            path = _s(args[0] if args else 'index.html')
            doc = _render_web_doc()
            try:
                with open(path, 'w', encoding='utf-8') as f:
                    f.write(doc)
            except Exception:
                pass
            return doc
        builtins['save_html'] = SdevBuiltin('save_html', _web_save_html, 0, 1)

        DIRECT_SKIP = {
            'input', 'select', 'button', 'textarea', 'label', 'progress',
            'table', 'menu', 'image', 'title', 'meta', 'link', 'script',
            'style', 'on', 'open', 'close', 'tag', 'page', 'canvas',
            'del', 'time', 'map',
        }
        for _t in ELEMENT_TAGS:
            if _t not in DIRECT_SKIP:
                builtins[_t] = SdevBuiltin(_t, lambda a, l=0, _tg=_t: _emit_el(_tg, a, l), 0, 5)
            builtins[f"html_{_t}"] = SdevBuiltin(f"html_{_t}", lambda a, l=0, _tg=_t: _emit_el(_tg, a, l), 0, 5)
            if _t not in VOID_TAGS:
                _ofn = SdevBuiltin(f"open_{_t}", lambda a, l=0, _tg=_t: _open_el(_tg, a, l), 0, 4)
                _cfn = SdevBuiltin(f"end_{_t}", lambda a, l=0: _close_el(), 0, 0)
                builtins[f"open_{_t}"] = _ofn
                builtins[f"end_{_t}"] = _cfn
                builtins[f"open{_t}"] = _ofn
                builtins[f"end{_t}"] = _cfn

        # Smart-dispatch shared UI/HTML names when web_state['produced'] is active
        for _sh in ('button', 'select', 'textarea', 'label', 'progress', 'table', 'menu', 'image', 'dialog'):
            _prev_ui = builtins.get(_sh)
            _web_fn = builtins.get('html_img' if _sh == 'image' else f"html_{_sh}")
            def _make_shared(p_ui, w_fn):
                def _disp(args, line=0):
                    if web_state['produced'] and not ui_active['root']:
                        return w_fn.func(args, line)
                    if p_ui:
                        return p_ui.func(args, line)
                    return w_fn.func(args, line)
                return _disp
            builtins[_sh] = SdevBuiltin(_sh, _make_shared(_prev_ui, _web_fn), 0, 5)

        _register_stats(builtins, self, web_state)

        orig_core_input = builtins.get('input')
        def _smart_input(args, line=0):
            if web_state['produced'] and not ui_active['root'] and (len(args) == 0 or isinstance(args[0], dict) or (len(args) > 1 and isinstance(args[1], dict))):
                return builtins['html_input'].func(args, line)
            if ui_active['root']:
                return _input_ui(args, line)
            if orig_core_input:
                return orig_core_input.func(args, line)
            return ''
        builtins['input'] = SdevBuiltin('input', _smart_input, 0, 3)

        self._register_fop_and_fp(builtins)

        # FFI buffer host parity builtins (matching src/lang/builtins/host.ts)
        import struct as _struct
        _ffi_buffers: Dict[int, bytearray] = {}
        _ffi_next = [1]
        def _ffi_get_buf(addr: Any, line: int) -> bytearray:
            b = _ffi_buffers.get(int(addr))
            if b is None:
                raise SdevError('ffi buffer address is not allocated', line)
            return b
        def _ffi_buf(args, line=0):
            sz = float(args[0]) if args else 0.0
            if not math.isfinite(sz) or sz <= 0:
                raise SdevError('ffi_buf() takes a positive byte size', line)
            addr = _ffi_next[0]
            _ffi_next[0] += 1
            _ffi_buffers[addr] = bytearray(int(math.ceil(sz)))
            return addr
        builtins['ffi_buf'] = SdevBuiltin('ffi_buf', _ffi_buf, 1, 1)
        builtins['ffi_free'] = SdevBuiltin('ffi_free', lambda args, line=0: _ffi_buffers.pop(int(args[0]), None) is not None, 1, 1)
        builtins['ffi_write_f64'] = SdevBuiltin('ffi_write_f64', lambda args, line=0: (_struct.pack_into('<d', _ffi_get_buf(args[0], line), int(args[1]) * 8, float(args[2])), True)[1], 3, 3)
        builtins['ffi_read_f64'] = SdevBuiltin('ffi_read_f64', lambda args, line=0: _struct.unpack_from('<d', _ffi_get_buf(args[0], line), int(args[1]) * 8)[0], 2, 2)
        builtins['ffi_write_i32'] = SdevBuiltin('ffi_write_i32', lambda args, line=0: (_struct.pack_into('<i', _ffi_get_buf(args[0], line), int(args[1]) * 4, int(args[2])), True)[1], 3, 3)
        builtins['ffi_read_i32'] = SdevBuiltin('ffi_read_i32', lambda args, line=0: _struct.unpack_from('<i', _ffi_get_buf(args[0], line), int(args[1]) * 4)[0], 2, 2)
        builtins['ffi_write_i64'] = SdevBuiltin('ffi_write_i64', lambda args, line=0: (_struct.pack_into('<q', _ffi_get_buf(args[0], line), int(args[1]) * 8, int(args[2])), True)[1], 3, 3)
        builtins['ffi_read_i64'] = SdevBuiltin('ffi_read_i64', lambda args, line=0: _struct.unpack_from('<q', _ffi_get_buf(args[0], line), int(args[1]) * 8)[0], 2, 2)
        builtins['ffi_write_ptr'] = SdevBuiltin('ffi_write_ptr', lambda args, line=0: (_struct.pack_into('<Q', _ffi_get_buf(args[0], line), int(args[1]) * 8, int(args[2])), True)[1], 3, 3)
        builtins['ffi_read_ptr'] = SdevBuiltin('ffi_read_ptr', lambda args, line=0: _struct.unpack_from('<Q', _ffi_get_buf(args[0], line), int(args[1]) * 8)[0], 2, 2)
        builtins['ffi_open'] = SdevBuiltin('ffi_open', lambda args, line=0: None, 1, 1)
        builtins['ffi_sym'] = SdevBuiltin('ffi_sym', lambda args, line=0: None, 2, 2)
        builtins['ffi_close'] = SdevBuiltin('ffi_close', lambda args, line=0: False, 1, 1)

        # WebGPU host bridge & CPU tensor fallback parity builtins (matching src/lang/builtins/host.ts)
        _wgpu_bufs: Dict[int, List[float]] = {}
        _wgpu_next = [1, 1]  # [buf_id, pipe_id]

        def _as_tensor_py(val: Any, label: str, line: int) -> Tuple[List[float], List[int]]:
            if isinstance(val, dict) and isinstance(val.get('data'), list) and isinstance(val.get('shape'), list):
                return ([float(x) for x in val['data']], [int(x) for x in val['shape']])
            if isinstance(val, list) and len(val) > 0 and isinstance(val[0], list):
                rows = len(val)
                cols = len(val[0])
                flat = [float(val[r][c]) for r in range(rows) for c in range(cols)]
                return (flat, [rows, cols])
            if isinstance(val, list):
                return ([float(x) for x in val], [len(val)])
            raise SdevError(f'{label} expects a tensor tome {{ data, shape }} or numeric matrix', line)

        def _mk_tensor_py(data: List[float], shape: List[int]) -> Dict[str, Any]:
            return {'data': data, 'shape': shape, 'grad': None, 'requires_grad': False}

        def _wgpu_buf_create_py(args, line=0):
            cnt = max(0, int(args[1] if len(args) > 1 else (args[0] if args else 0)))
            bid = _wgpu_next[0]
            _wgpu_next[0] += 1
            _wgpu_bufs[bid] = [0.0] * cnt
            return bid

        def _wgpu_buf_write_py(args, line=0):
            buf = _wgpu_bufs.get(int(args[0]))
            if buf is None:
                return 0
            src = args[1] if isinstance(args[1], list) else []
            off = int(args[2]) if len(args) > 2 else 0
            cnt = int(args[3]) if len(args) > 3 else len(src)
            for idx in range(cnt):
                if off + idx < len(buf):
                    buf[off + idx] = float(src[idx])
            return 1

        def _wgpu_buf_read_py(args, line=0):
            buf = _wgpu_bufs.get(int(args[0]))
            cnt = max(0, int(args[1]) if len(args) > 1 else (len(buf) if buf else 0))
            if buf is None:
                return [0.0] * cnt
            return list(buf[:cnt])

        def _wgpu_upload_py(args, line=0):
            data, shape = _as_tensor_py(args[0], 'wgpu_upload()', line)
            bid = _wgpu_next[0]
            _wgpu_next[0] += 1
            _wgpu_bufs[bid] = list(data)
            return [bid, len(data), list(shape)]

        def _wgpu_download_py(args, line=0):
            gbuf = args[0] if args else None
            if not isinstance(gbuf, list) or len(gbuf) < 3:
                raise SdevError('wgpu_download() expects a GPU buffer record [handle, len, shape]', line)
            bid = int(gbuf[0])
            cnt = int(gbuf[1])
            shape = [int(x) for x in gbuf[2]] if isinstance(gbuf[2], list) else [cnt]
            buf = _wgpu_bufs.get(bid)
            return _mk_tensor_py(list(buf[:cnt]) if buf is not None else [0.0] * cnt, shape)

        def _wgpu_free_py(args, line=0):
            g = args[0] if args else 0
            bid = int(g[0]) if isinstance(g, list) and g else int(g)
            _wgpu_bufs.pop(bid, None)
            return 0

        def _wgpu_matmul_py(args, line=0):
            ad, ash = _as_tensor_py(args[0], 'wgpu_matmul()', line)
            bd, bsh = _as_tensor_py(args[1], 'wgpu_matmul()', line)
            if len(ash) != 2 or len(bsh) != 2 or ash[1] != bsh[0]:
                raise SdevError(f'wgpu_matmul() shape mismatch: {ash} vs {bsh}', line)
            m_dim, k_dim, n_dim = ash[0], ash[1], bsh[1]
            out = [0.0] * (m_dim * n_dim)
            for r in range(m_dim):
                r_off = r * k_dim
                c_off = r * n_dim
                for k in range(k_dim):
                    aik = ad[r_off + k]
                    b_off = k * n_dim
                    for c in range(n_dim):
                        out[c_off + c] += aik * bd[b_off + c]
            return _mk_tensor_py(out, [m_dim, n_dim])

        def _wgpu_add_py(args, line=0):
            ad, ash = _as_tensor_py(args[0], 'wgpu_add()', line)
            bd, _ = _as_tensor_py(args[1], 'wgpu_add()', line)
            if len(ad) != len(bd):
                raise SdevError(f'wgpu_add() length mismatch: {len(ad)} vs {len(bd)}', line)
            return _mk_tensor_py([ad[i] + bd[i] for i in range(len(ad))], list(ash))

        def _wgpu_relu_py(args, line=0):
            xd, xsh = _as_tensor_py(args[0], 'wgpu_relu()', line)
            return _mk_tensor_py([0.0 if v < 0.0 else v for v in xd], list(xsh))

        builtins['__wgpu_probe'] = SdevBuiltin('__wgpu_probe', lambda args, line=0: 0, 0, 0)
        builtins['wgpu_is_available'] = SdevBuiltin('wgpu_is_available', lambda args, line=0: False, 0, 0)
        builtins['wgpu_init'] = SdevBuiltin('wgpu_init', lambda args, line=0: 0, 0, 0)
        builtins['gpu_init'] = builtins['wgpu_init']
        builtins['__wgpu_request_device'] = builtins['wgpu_init']
        builtins['wgpu_device_info'] = SdevBuiltin('wgpu_device_info', lambda args, line=0: 'webgpu: unavailable (falling back to CPU)', 0, 1)
        builtins['__wgpu_device_info'] = builtins['wgpu_device_info']
        builtins['__wgpu_buffer_create'] = SdevBuiltin('__wgpu_buffer_create', _wgpu_buf_create_py, 1, 2)
        builtins['__wgpu_buffer_write'] = SdevBuiltin('__wgpu_buffer_write', _wgpu_buf_write_py, 2, 4)
        builtins['__wgpu_buffer_read'] = SdevBuiltin('__wgpu_buffer_read', _wgpu_buf_read_py, 1, 2)
        builtins['__wgpu_buffer_free'] = SdevBuiltin('__wgpu_buffer_free', lambda args, line=0: (1 if _wgpu_bufs.pop(int(args[0]), None) is not None else 0), 1, 1)
        builtins['__wgpu_pipeline_create'] = SdevBuiltin('__wgpu_pipeline_create', lambda args, line=0: (_wgpu_next.__setitem__(1, _wgpu_next[1] + 1) or (_wgpu_next[1] - 1)), 2, 3)
        builtins['__wgpu_dispatch'] = SdevBuiltin('__wgpu_dispatch', lambda args, line=0: 0, 4, 7)
        builtins['__wgpu_lost'] = SdevBuiltin('__wgpu_lost', lambda args, line=0: 0, 0, 1)
        builtins['wgpu_upload'] = SdevBuiltin('wgpu_upload', _wgpu_upload_py, 1, 1)
        builtins['wgpu_download'] = SdevBuiltin('wgpu_download', _wgpu_download_py, 1, 1)
        builtins['wgpu_free'] = SdevBuiltin('wgpu_free', _wgpu_free_py, 1, 1)
        builtins['wgpu_matmul'] = SdevBuiltin('wgpu_matmul', _wgpu_matmul_py, 2, 2)
        builtins['gpu_matmul'] = builtins['wgpu_matmul']
        builtins['wgpu_add'] = SdevBuiltin('wgpu_add', _wgpu_add_py, 2, 2)
        builtins['gpu_add'] = builtins['wgpu_add']
        builtins['wgpu_relu'] = SdevBuiltin('wgpu_relu', _wgpu_relu_py, 1, 1)
        builtins['gpu_relu'] = builtins['wgpu_relu']
        builtins['wgpu_heartbeat'] = SdevBuiltin('wgpu_heartbeat', lambda args, line=0: 0, 0, 0)

        def _ffi_call_py(args, line=0):
            raise SdevError('ffi_call() — no native FFI host available', line)
        builtins['ffi_call'] = SdevBuiltin('ffi_call', _ffi_call_py, 3, 4)

        return builtins

    def _is_callable_val(self, v: Any) -> bool:
        return isinstance(v, (SdevBuiltin, SdevUserFunc, SdevLambda, SdevBoundMethod, SdevAsyncFunc))

    def _fop_resolve_name(self, feat_or_name: Any, line: int) -> str:
        if isinstance(feat_or_name, str):
            return feat_or_name
        if isinstance(feat_or_name, dict) and isinstance(feat_or_name.get('name'), str):
            return feat_or_name['name']
        raise SdevError('Expected feature name or feature object', line)

    def _fop_is_enabled(self, feat_or_name: Any) -> bool:
        if isinstance(feat_or_name, str):
            name = feat_or_name
        elif isinstance(feat_or_name, dict) and feat_or_name.get('__feature__'):
            name = str(feat_or_name.get('name', ''))
        else:
            return False
        return bool(name and name in self._fop['active'])

    def _fop_get_exclusions(self, name: str) -> List[str]:
        out: List[str] = []
        seen = set()
        def _add(x: str):
            if x not in seen:
                seen.add(x)
                out.append(x)
        feat = self._fop['features'].get(name)
        if feat:
            for ex in feat.get('excludes', []):
                _add(ex)
        for ex in self._fop['excludes'].get(name, []):
            _add(ex)
        for active in self._fop['active']:
            af = self._fop['features'].get(active)
            if af and name in af.get('excludes', []):
                _add(active)
            if name in self._fop['excludes'].get(active, []):
                _add(active)
        return out

    def _fop_get_requirements(self, name: str) -> List[str]:
        out: List[str] = []
        seen = set()
        def _add(x: str):
            if x not in seen:
                seen.add(x)
                out.append(x)
        feat = self._fop['features'].get(name)
        if feat:
            for req in feat.get('requires', []):
                _add(req)
        for req in self._fop['requires'].get(name, []):
            _add(req)
        return out

    def _fop_enable(self, feat_or_name: Any, line: int, visiting: Optional[set] = None) -> bool:
        if visiting is None:
            visiting = set()
        if isinstance(feat_or_name, dict) and feat_or_name.get('__feature__'):
            fname = feat_or_name.get('name')
            if fname and fname not in self._fop['features']:
                self._fop['features'][fname] = feat_or_name
        name = self._fop_resolve_name(feat_or_name, line)
        if self._fop_is_enabled(name):
            return True
        if name in visiting:
            raise SdevError(f"Cyclic feature requirement involving '{name}'", line)
        visiting.add(name)

        for ex in self._fop_get_exclusions(name):
            if self._fop_is_enabled(ex):
                raise SdevError(f"Feature '{name}' excludes active feature '{ex}'", line)

        for req in self._fop_get_requirements(name):
            if not self._fop_is_enabled(req):
                if req not in self._fop['features']:
                    raise SdevError(f"Feature '{name}' requires unregistered feature '{req}'", line)
                self._fop_enable(req, line, visiting)

        feat = self._fop['features'].get(name)
        if feat is not None:
            feat['active'] = True
        if name not in self._fop['active']:
            self._fop['active'].append(name)
        visiting.discard(name)
        return True

    def _fop_disable(self, feat_or_name: Any, line: int) -> bool:
        name = self._fop_resolve_name(feat_or_name, line)
        feat = self._fop['features'].get(name)
        if feat is not None:
            feat['active'] = False
        self._fop['active'] = [n for n in self._fop['active'] if n != name]
        return False

    def _fop_toggle(self, feat_or_name: Any, line: int) -> bool:
        name = self._fop_resolve_name(feat_or_name, line)
        if self._fop_is_enabled(name):
            self._fop_disable(name, line)
            return False
        self._fop_enable(name, line)
        return True

    def _fop_snapshot(self) -> dict:
        return {
            'active': list(self._fop['active']),
            'states': {k: bool(v.get('active')) for k, v in self._fop['features'].items()},
        }

    def _fop_restore(self, snap: dict) -> None:
        self._fop['active'] = list(snap['active'])
        for k, feat in self._fop['features'].items():
            prev = snap['states'].get(k)
            feat['active'] = prev if prev is not None else (k in self._fop['active'])

    def _fop_with_proceed(self, prev_fn: Any, body_cb: Callable[[], Any]) -> Any:
        self._fop['proceed_stack'].append(prev_fn)
        try:
            return body_cb()
        finally:
            self._fop['proceed_stack'].pop()

    def _fop_call_proceed(self, args: List[Any], line: int) -> Any:
        if not self._fop['proceed_stack']:
            raise SdevError('proceed() called outside of a feature refinement', line)
        prev = self._fop['proceed_stack'].pop()
        try:
            return self._call_function(prev, args, line)
        finally:
            self._fop['proceed_stack'].append(prev)

    def _fop_chain_method(self, prev_fn: Any, new_fn: Any) -> SdevBuiltin:
        fallback = prev_fn if prev_fn is not None else SdevBuiltin('noop', lambda a, l: None)
        def _chained(args, call_line):
            return self._fop_with_proceed(fallback, lambda: self._call_function(new_fn, args, call_line))
        return SdevBuiltin('fop_layered', _chained)

    def _fop_validate_selection(self, selection: List[str], model: Optional[dict] = None) -> dict:
        errors: List[str] = []
        selected = set(selection)

        if model is not None:
            m_feats = model.get('features', [])
            if m_feats:
                for s in selection:
                    if s not in m_feats and s not in errors:
                        errors.append(f"Unknown feature '{s}' in model '{model.get('name', '')}'")
            for m in model.get('mandatory', []):
                if m not in selected:
                    errors.append(f"Missing mandatory feature '{m}'")
            for alt_group in model.get('alternatives', []):
                cnt = sum(1 for f in alt_group if f in selected)
                if cnt != 1:
                    errors.append(f"Alternative group [{', '.join(alt_group)}] requires exactly 1 feature (got {cnt})")
            for or_group in model.get('or_groups', []):
                cnt = sum(1 for f in or_group if f in selected)
                if cnt < 1:
                    errors.append(f"OR group [{', '.join(or_group)}] requires at least 1 feature")

        def req_sources(f: str) -> List[str]:
            out = list(self._fop_get_requirements(f))
            if model and f in model.get('requires', {}):
                for r in model['requires'][f]:
                    if r not in out:
                        out.append(r)
            return out

        def ex_sources(f: str) -> List[str]:
            out = list(self._fop_get_exclusions(f))
            if model and f in model.get('excludes', {}):
                for e in model['excludes'][f]:
                    if e not in out:
                        out.append(e)
            return out

        for f in selection:
            for req in req_sources(f):
                if req not in selected:
                    errors.append(f"Feature '{f}' requires '{req}'")
            for ex in ex_sources(f):
                if ex in selected:
                    pair = f"'{f}' excludes '{ex}'" if f < ex else f"'{ex}' excludes '{f}'"
                    msg = f"Feature conflict: {pair}"
                    if msg not in errors:
                        errors.append(msg)

        resolved: List[str] = []
        seen = set()
        def visit(f: str):
            if f in seen:
                return
            seen.add(f)
            for r in req_sources(f):
                visit(r)
            resolved.append(f)
        if model:
            for m in model.get('mandatory', []):
                visit(m)
        for f in selection:
            visit(f)

        return {'valid': len(errors) == 0, 'errors': errors, 'resolved': resolved}

    def _build_feature_obj(self, name: str, requires=None, excludes=None, fields=None, methods=None, refinements=None, active: bool = False) -> dict:
        reserved = {'__feature__', 'name', 'active', 'requires', 'excludes', 'fields', 'methods', 'refinements'}
        fields_d = dict(fields or {})
        methods_d = dict(methods or {})
        feat = {
            '__feature__': True,
            'name': name,
            'active': bool(active),
            'requires': list(requires or []),
            'excludes': list(excludes or []),
            'fields': fields_d,
            'methods': methods_d,
            'refinements': list(refinements or []),
        }
        for k, v in fields_d.items():
            if k not in reserved:
                feat[k] = v
        for k, v in methods_d.items():
            if k not in reserved:
                feat[k] = v
        return feat

    def _register_fop_and_fp(self, builtins: Dict[str, SdevBuiltin]) -> None:
        reserved = {'__feature__', 'name', 'active', 'requires', 'excludes', 'fields', 'methods', 'refinements'}

        def _as_fn(v: Any, msg: str, line: int):
            if not self._is_callable_val(v):
                raise SdevError(msg, line)
            return v

        def _is_ph(v: Any) -> bool:
            return isinstance(v, dict) and bool(v.get('__sdev_placeholder__'))

        def _resolve_feat_obj(arg: Any, line: int) -> dict:
            if isinstance(arg, dict) and arg.get('__feature__'):
                return arg
            if isinstance(arg, str):
                f = self._fop['features'].get(arg)
                if not f:
                    raise SdevError(f"Unknown feature '{arg}'", line)
                return f
            if isinstance(arg, dict):
                fname = arg.get('name') if isinstance(arg.get('name'), str) else 'anonymous'
                fields = dict(arg['fields']) if isinstance(arg.get('fields'), dict) else {}
                methods = {}
                if isinstance(arg.get('methods'), dict):
                    for k, v in arg['methods'].items():
                        if self._is_callable_val(v):
                            methods[k] = v
                for k, v in arg.items():
                    if k in reserved:
                        continue
                    if self._is_callable_val(v):
                        methods[k] = v
                    else:
                        fields[k] = v
                return self._build_feature_obj(
                    fname,
                    [str(x) for x in arg.get('requires', [])] if isinstance(arg.get('requires'), list) else [],
                    [str(x) for x in arg.get('excludes', [])] if isinstance(arg.get('excludes'), list) else [],
                    fields,
                    methods,
                )
            raise SdevError('Expected a feature object or name', line)

        # ============= Function-Oriented Programming (FP) Builtins =============

        def _compose(args, line):
            if len(args) < 2:
                raise SdevError('compose() takes at least 2 arguments', line)
            fns = [_as_fn(a, 'All arguments must be functions', line) for a in args]
            def _composed(inner, call_line):
                res = self._call_function(fns[-1], inner, call_line)
                for fn in reversed(fns[:-1]):
                    res = self._call_function(fn, [res], call_line)
                return res
            return SdevBuiltin('composed', _composed)
        builtins['compose'] = SdevBuiltin('compose', _compose)

        def _pipe(args, line):
            if len(args) < 2:
                raise SdevError('pipe() takes at least 2 arguments (value, ...fns)', line)
            res = args[0]
            for fn in args[1:]:
                _as_fn(fn, 'Arguments after first must be functions', line)
                res = self._call_function(fn, [res], line)
            return res
        builtins['pipe'] = SdevBuiltin('pipe', _pipe)

        def _curry(args, line):
            if len(args) != 2:
                raise SdevError('curry() takes 2 arguments (fn, arity)', line)
            fn = _as_fn(args[0], 'First argument must be a function', line)
            arity = int(args[1])
            def _make_curried(collected):
                def _step(inner, call_line):
                    all_args = collected + inner
                    if len(all_args) >= arity:
                        return self._call_function(fn, all_args, call_line)
                    return _make_curried(all_args)
                return SdevBuiltin('curried', _step)
            return _make_curried([])
        builtins['curry'] = SdevBuiltin('curry', _curry, 2, 2)

        def _memoize(args, line):
            if len(args) != 1:
                raise SdevError('memoize() takes 1 argument', line)
            fn = _as_fn(args[0], 'Argument must be a function', line)
            cache = {}
            def _memo(inner, call_line):
                try:
                    key = json.dumps(inner, sort_keys=True, default=str)
                except Exception:
                    key = repr(inner)
                if key in cache:
                    return cache[key]
                res = self._call_function(fn, inner, call_line)
                cache[key] = res
                return res
            return SdevBuiltin('memoized', _memo)
        builtins['memoize'] = SdevBuiltin('memoize', _memoize, 1, 1)

        # Monadic Option & Result
        builtins['Some'] = SdevBuiltin('Some', lambda a, l: {'is_some': True, 'is_none': False, 'val': a[0] if a else None}, 1, 1)
        builtins['None'] = SdevBuiltin('None', lambda a, l: {'is_some': False, 'is_none': True, 'val': None}, 0, 0)
        builtins['is_some'] = SdevBuiltin('is_some', lambda a, l: isinstance(a[0], dict) and bool(a[0].get('is_some')), 1, 1)
        builtins['is_none'] = SdevBuiltin('is_none', lambda a, l: isinstance(a[0], dict) and bool(a[0].get('is_none')), 1, 1)

        def _unwrap_or(args, line):
            o = args[0] if args else None
            fallback = args[1] if len(args) > 1 else None
            if isinstance(o, dict) and (o.get('is_some') or o.get('is_ok')):
                return o.get('val')
            return fallback
        builtins['unwrap_or'] = SdevBuiltin('unwrap_or', _unwrap_or, 2, 2)

        def _map_some(args, line):
            opt, fn = args[0], args[1]
            if not isinstance(opt, dict) or not opt.get('is_some'):
                return opt
            _as_fn(fn, 'Second argument must be a function', line)
            return {'is_some': True, 'is_none': False, 'val': self._call_function(fn, [opt.get('val')], line)}
        builtins['map_some'] = SdevBuiltin('map_some', _map_some, 2, 2)

        def _flat_map_some(args, line):
            opt, fn = args[0], args[1]
            if not isinstance(opt, dict) or not opt.get('is_some'):
                return opt
            _as_fn(fn, 'Second argument must be a function', line)
            return self._call_function(fn, [opt.get('val')], line)
        builtins['flat_map_some'] = SdevBuiltin('flat_map_some', _flat_map_some, 2, 2)

        builtins['Ok'] = SdevBuiltin('Ok', lambda a, l: {'is_ok': True, 'is_err': False, 'val': a[0] if a else None, 'err': None}, 1, 1)
        builtins['Err'] = SdevBuiltin('Err', lambda a, l: {'is_ok': False, 'is_err': True, 'val': None, 'err': a[0] if a else None}, 1, 1)
        builtins['is_ok'] = SdevBuiltin('is_ok', lambda a, l: isinstance(a[0], dict) and bool(a[0].get('is_ok')), 1, 1)
        builtins['is_err'] = SdevBuiltin('is_err', lambda a, l: isinstance(a[0], dict) and bool(a[0].get('is_err')), 1, 1)

        def _result_unwrap_or(args, line):
            r = args[0] if args else None
            fallback = args[1] if len(args) > 1 else None
            if isinstance(r, dict) and r.get('is_ok'):
                return r.get('val')
            return fallback
        builtins['result_unwrap_or'] = SdevBuiltin('result_unwrap_or', _result_unwrap_or, 2, 2)

        def _map_ok(args, line):
            r, fn = args[0], args[1]
            if not isinstance(r, dict) or not r.get('is_ok'):
                return r
            _as_fn(fn, 'Second argument must be a function', line)
            return {'is_ok': True, 'is_err': False, 'val': self._call_function(fn, [r.get('val')], line), 'err': None}
        builtins['map_ok'] = SdevBuiltin('map_ok', _map_ok, 2, 2)

        def _flat_map_ok(args, line):
            r, fn = args[0], args[1]
            if not isinstance(r, dict) or not r.get('is_ok'):
                return r
            _as_fn(fn, 'Second argument must be a function', line)
            return self._call_function(fn, [r.get('val')], line)
        builtins['flat_map_ok'] = SdevBuiltin('flat_map_ok', _flat_map_ok, 2, 2)

        # Combinators
        def _partial(args, line):
            if len(args) < 1:
                raise SdevError('partial() takes at least 1 argument (fn, ...args)', line)
            fn = _as_fn(args[0], 'First argument to partial() must be a function', line)
            bound = args[1:]
            def _applied(rest, call_line):
                ri = 0
                final_args = []
                for b in bound:
                    if _is_ph(b) and ri < len(rest):
                        final_args.append(rest[ri])
                        ri += 1
                    else:
                        final_args.append(b)
                while ri < len(rest):
                    final_args.append(rest[ri])
                    ri += 1
                return self._call_function(fn, final_args, call_line)
            return SdevBuiltin('partial', _applied)
        builtins['partial'] = SdevBuiltin('partial', _partial)

        def _partial_right(args, line):
            if len(args) < 1:
                raise SdevError('partial_right() takes at least 1 argument (fn, ...args)', line)
            fn = _as_fn(args[0], 'First argument to partial_right() must be a function', line)
            bound = args[1:]
            has_ph = any(_is_ph(b) for b in bound)
            def _applied(rest, call_line):
                if has_ph:
                    ri = 0
                    resolved = []
                    for b in bound:
                        if _is_ph(b) and ri < len(rest):
                            resolved.append(rest[ri])
                            ri += 1
                        else:
                            resolved.append(b)
                    return self._call_function(fn, rest[ri:] + resolved, call_line)
                return self._call_function(fn, list(rest) + list(bound), call_line)
            return SdevBuiltin('partial_right', _applied)
        builtins['partial_right'] = SdevBuiltin('partial_right', _partial_right)

        def _flip(args, line):
            if len(args) != 1:
                raise SdevError('flip() takes 1 argument', line)
            fn = _as_fn(args[0], 'Argument to flip() must be a function', line)
            def _flipped(inner, call_line):
                if len(inner) < 2:
                    return self._call_function(fn, inner, call_line)
                return self._call_function(fn, [inner[1], inner[0]] + list(inner[2:]), call_line)
            return SdevBuiltin('flipped', _flipped)
        builtins['flip'] = SdevBuiltin('flip', _flip, 1, 1)

        id_comb = SdevBuiltin('identity_fn', lambda a, l: a[0] if a else None)
        builtins['identity_fn'] = id_comb
        builtins['id_fn'] = id_comb

        const_comb = SdevBuiltin('constant', lambda a, l: SdevBuiltin('always_val', lambda _a, _l, _v=(a[0] if a else None): _v))
        builtins['constant'] = const_comb
        builtins['always'] = const_comb

        def _juxt(args, line):
            if len(args) == 0:
                raise SdevError('juxt() requires at least 1 function', line)
            raw = args[0] if (len(args) == 1 and isinstance(args[0], list)) else args
            fns = [_as_fn(f, 'All arguments to juxt() must be functions', line) for f in raw]
            return SdevBuiltin('juxt_fn', lambda inner, call_line: [self._call_function(f, inner, call_line) for f in fns])
        builtins['juxt'] = SdevBuiltin('juxt', _juxt)

        def _converge(args, line):
            if len(args) != 2:
                raise SdevError('converge() takes 2 arguments (afterFn, branchFns)', line)
            after_fn = _as_fn(args[0], 'First argument to converge() must be a function', line)
            if not isinstance(args[1], list):
                raise SdevError('Second argument to converge() must be a list of functions', line)
            branches = [_as_fn(f, 'All branch elements in converge() must be functions', line) for f in args[1]]
            def _conv(inner, call_line):
                vals = [self._call_function(bf, inner, call_line) for bf in branches]
                return self._call_function(after_fn, vals, call_line)
            return SdevBuiltin('converge_fn', _conv)
        builtins['converge'] = SdevBuiltin('converge', _converge, 2, 2)

        def _ap(args, line):
            if len(args) != 2:
                raise SdevError('ap() takes 2 arguments (fns, values)', line)
            left, right = args[0], args[1]
            if isinstance(left, list) and isinstance(right, list):
                out = []
                for f in left:
                    _as_fn(f, 'ap() list elements on left must be functions', line)
                    for v in right:
                        out.append(self._call_function(f, [v], line))
                return out
            if isinstance(left, dict) and (left.get('is_some') or left.get('is_none')):
                if not left.get('is_some') or not isinstance(right, dict) or not right.get('is_some'):
                    return {'is_some': False, 'is_none': True, 'val': None}
                fn = _as_fn(left.get('val'), 'Option ap() requires a function inside Some', line)
                return {'is_some': True, 'is_none': False, 'val': self._call_function(fn, [right.get('val')], line)}
            if isinstance(left, dict) and (left.get('is_ok') or left.get('is_err')):
                if not left.get('is_ok'):
                    return left
                if not isinstance(right, dict) or not right.get('is_ok'):
                    return right
                fn = _as_fn(left.get('val'), 'Result ap() requires a function inside Ok', line)
                return {'is_ok': True, 'is_err': False, 'val': self._call_function(fn, [right.get('val')], line), 'err': None}
            raise SdevError('ap() requires lists, Options, or Results', line)
        builtins['ap'] = SdevBuiltin('ap', _ap, 2, 2)

        def _tap(args, line):
            if len(args) == 1:
                fn = _as_fn(args[0], 'tap(fn) expects a function', line)
                def _tapped(inner, call_line):
                    self._call_function(fn, inner, call_line)
                    return inner[0] if inner else None
                return SdevBuiltin('tap_fn', _tapped)
            if len(args) == 2:
                fn = _as_fn(args[1], 'Second argument to tap(val, fn) must be a function', line)
                self._call_function(fn, [args[0]], line)
                return args[0]
            raise SdevError('tap() takes 1 or 2 arguments', line)
        builtins['tap'] = SdevBuiltin('tap', _tap, 1, 2)

        def _thru(args, line):
            if len(args) != 2:
                raise SdevError('thru() takes 2 arguments (value, fn)', line)
            fn = _as_fn(args[1], 'Second argument to thru() must be a function', line)
            return self._call_function(fn, [args[0]], line)
        builtins['thru'] = SdevBuiltin('thru', _thru, 2, 2)

        def _once(args, line):
            if len(args) != 1:
                raise SdevError('once() takes 1 argument', line)
            fn = _as_fn(args[0], 'Argument to once() must be a function', line)
            state = {'called': False, 'val': None}
            def _onced(inner, call_line):
                if not state['called']:
                    state['called'] = True
                    state['val'] = self._call_function(fn, inner, call_line)
                return state['val']
            return SdevBuiltin('once_fn', _onced)
        builtins['once'] = SdevBuiltin('once', _once, 1, 1)

        def _trampoline(args, line):
            if len(args) < 1:
                raise SdevError('trampoline() takes at least 1 argument', line)
            fn = _as_fn(args[0], 'First argument to trampoline() must be a function', line)
            def _run_tramp(init_args, call_line):
                res = self._call_function(fn, init_args, call_line)
                while self._is_callable_val(res):
                    res = self._call_function(res, [], call_line)
                return res
            if len(args) > 1:
                return _run_tramp(args[1:], line)
            return SdevBuiltin('trampoline_fn', _run_tramp)
        builtins['trampoline'] = SdevBuiltin('trampoline', _trampoline)

        def _complement(args, line):
            if len(args) != 1:
                raise SdevError('complement() takes 1 argument', line)
            pred = _as_fn(args[0], 'Argument to complement() must be a function', line)
            return SdevBuiltin('complement_fn', lambda inner, call_line: not self._is_truthy(self._call_function(pred, inner, call_line)))
        comp_b = SdevBuiltin('complement', _complement, 1, 1)
        builtins['complement'] = comp_b
        builtins['negate_fn'] = comp_b

        def _both(args, line):
            if len(args) != 2:
                raise SdevError('both() takes 2 predicates', line)
            p1 = _as_fn(args[0], 'First argument to both() must be a function', line)
            p2 = _as_fn(args[1], 'Second argument to both() must be a function', line)
            return SdevBuiltin('both_fn', lambda inner, cl: self._is_truthy(self._call_function(p1, inner, cl)) and self._is_truthy(self._call_function(p2, inner, cl)))
        builtins['both'] = SdevBuiltin('both', _both, 2, 2)

        def _either_fn(args, line):
            if len(args) != 2:
                raise SdevError('either_fn() takes 2 predicates', line)
            p1 = _as_fn(args[0], 'First argument to either_fn() must be a function', line)
            p2 = _as_fn(args[1], 'Second argument to either_fn() must be a function', line)
            return SdevBuiltin('either_pred', lambda inner, cl: self._is_truthy(self._call_function(p1, inner, cl)) or self._is_truthy(self._call_function(p2, inner, cl)))
        builtins['either_fn'] = SdevBuiltin('either_fn', _either_fn, 2, 2)

        def _all_pass(args, line):
            if len(args) != 1 or not isinstance(args[0], list):
                raise SdevError('all_pass() takes a list of predicates', line)
            preds = [_as_fn(p, 'all_pass() elements must be functions', line) for p in args[0]]
            return SdevBuiltin('all_pass_fn', lambda inner, cl: all(self._is_truthy(self._call_function(p, inner, cl)) for p in preds))
        builtins['all_pass'] = SdevBuiltin('all_pass', _all_pass, 1, 1)

        def _any_pass(args, line):
            if len(args) != 1 or not isinstance(args[0], list):
                raise SdevError('any_pass() takes a list of predicates', line)
            preds = [_as_fn(p, 'any_pass() elements must be functions', line) for p in args[0]]
            return SdevBuiltin('any_pass_fn', lambda inner, cl: any(self._is_truthy(self._call_function(p, inner, cl)) for p in preds))
        builtins['any_pass'] = SdevBuiltin('any_pass', _any_pass, 1, 1)

        def _cond(args, line):
            if len(args) != 1 or not isinstance(args[0], list):
                raise SdevError('cond() takes a list of [predicate, transform] pairs', line)
            pairs = []
            for pair in args[0]:
                if not isinstance(pair, list) or len(pair) < 2:
                    raise SdevError('Each cond() branch must be a [predicate, fn] pair', line)
                pairs.append((
                    _as_fn(pair[0], 'cond() predicate must be a function', line),
                    _as_fn(pair[1], 'cond() handler must be a function', line),
                ))
            def _run_cond(inner, cl):
                for pred, fn in pairs:
                    if self._is_truthy(self._call_function(pred, inner, cl)):
                        return self._call_function(fn, inner, cl)
                return None
            return SdevBuiltin('cond_fn', _run_cond)
        builtins['cond'] = SdevBuiltin('cond', _cond, 1, 1)

        # Functional Lenses
        def _make_prop_lens(key):
            def _get(a, _l):
                t = a[0]
                if isinstance(t, list) and isinstance(key, (int, float)) and not isinstance(key, bool):
                    idx = int(key)
                    return t[idx] if 0 <= idx < len(t) else None
                if isinstance(t, dict):
                    return t.get(self._stringify(key))
                return None
            def _set(a, _l):
                val, t = a[0], a[1]
                if isinstance(t, list) and isinstance(key, (int, float)) and not isinstance(key, bool):
                    copy = list(t)
                    idx = int(key)
                    while len(copy) <= idx:
                        copy.append(None)
                    copy[idx] = val
                    return copy
                base = dict(t) if isinstance(t, dict) else {}
                base[self._stringify(key)] = val
                return base
            return {
                '__lens__': True,
                'get': SdevBuiltin('lens_get', _get, 1, 1),
                'set': SdevBuiltin('lens_set', _set, 2, 2),
            }

        def _lens(args, line):
            if len(args) != 2:
                raise SdevError('lens() takes 2 arguments (getter, setter)', line)
            g = _as_fn(args[0], 'lens() getter must be a function', line)
            s = _as_fn(args[1], 'lens() setter must be a function', line)
            return {'__lens__': True, 'get': g, 'set': s}
        builtins['lens'] = SdevBuiltin('lens', _lens, 2, 2)

        def _lens_prop(args, line):
            if len(args) != 1:
                raise SdevError('lens_prop() takes 1 argument (key)', line)
            k = args[0] if (isinstance(args[0], (int, float)) and not isinstance(args[0], bool)) else self._stringify(args[0])
            return _make_prop_lens(k)
        builtins['lens_prop'] = SdevBuiltin('lens_prop', _lens_prop, 1, 1)

        def _lens_path(args, line):
            if len(args) != 1 or not isinstance(args[0], list):
                raise SdevError('lens_path() takes 1 argument (list of keys/indices)', line)
            path = list(args[0])
            def _get_at(obj):
                cur = obj
                for seg in path:
                    if cur is None:
                        return None
                    if isinstance(cur, list) and isinstance(seg, (int, float)) and not isinstance(seg, bool):
                        idx = int(seg)
                        cur = cur[idx] if 0 <= idx < len(cur) else None
                    elif isinstance(cur, dict):
                        cur = cur.get(self._stringify(seg))
                    else:
                        return None
                return cur
            def _set_at(obj, idx, val):
                if idx >= len(path):
                    return val
                seg = path[idx]
                if isinstance(obj, list) and isinstance(seg, (int, float)) and not isinstance(seg, bool):
                    copy = list(obj)
                    sidx = int(seg)
                    while len(copy) <= sidx:
                        copy.append(None)
                    copy[sidx] = _set_at(copy[sidx], idx + 1, val)
                    return copy
                k = self._stringify(seg)
                base = dict(obj) if isinstance(obj, dict) else {}
                base[k] = _set_at(base.get(k), idx + 1, val)
                return base
            return {
                '__lens__': True,
                'get': SdevBuiltin('lens_path_get', lambda a, l: _get_at(a[0]), 1, 1),
                'set': SdevBuiltin('lens_path_set', lambda a, l: _set_at(a[1], 0, a[0]), 2, 2),
            }
        builtins['lens_path'] = SdevBuiltin('lens_path', _lens_path, 1, 1)

        def _view(args, line):
            if len(args) != 2:
                raise SdevError('view() takes 2 arguments (lens, target)', line)
            l = args[0]
            if not isinstance(l, dict) or not self._is_callable_val(l.get('get')):
                raise SdevError('First argument to view() must be a lens', line)
            return self._call_function(l['get'], [args[1]], line)
        builtins['view'] = SdevBuiltin('view', _view, 2, 2)

        def _set_over(args, line):
            if len(args) != 3:
                raise SdevError('set_over() takes 3 arguments (lens, value, target)', line)
            l = args[0]
            if not isinstance(l, dict) or not self._is_callable_val(l.get('set')):
                raise SdevError('First argument to set_over() must be a lens', line)
            return self._call_function(l['set'], [args[1], args[2]], line)
        builtins['set_over'] = SdevBuiltin('set_over', _set_over, 3, 3)

        def _over(args, line):
            if len(args) != 3:
                raise SdevError('over() takes 3 arguments (lensOrKey, fn, target)', line)
            k = args[0]
            l = _make_prop_lens(k) if isinstance(k, (str, int, float)) and not isinstance(k, bool) else k
            if not isinstance(l, dict) or not self._is_callable_val(l.get('get')) or not self._is_callable_val(l.get('set')):
                raise SdevError('First argument to over() must be a lens or property key', line)
            fn = _as_fn(args[1], 'Second argument to over() must be a function', line)
            cur = self._call_function(l['get'], [args[2]], line)
            nxt = self._call_function(fn, [cur], line)
            return self._call_function(l['set'], [nxt, args[2]], line)
        builtins['over'] = SdevBuiltin('over', _over, 3, 3)

        # Transducers
        def _xf_map(args, line):
            if len(args) != 1:
                raise SdevError('xf_map() takes 1 argument (fn)', line)
            fn = _as_fn(args[0], 'xf_map() argument must be a function', line)
            def _xf(step_args, step_line):
                step = _as_fn(step_args[0], 'Transducer expects a step reducer function', step_line)
                return SdevBuiltin('xf_map_step', lambda ra, rl: self._call_function(step, [ra[0], self._call_function(fn, [ra[1]], rl)], rl))
            return SdevBuiltin('xf_map_fn', _xf)
        builtins['xf_map'] = SdevBuiltin('xf_map', _xf_map, 1, 1)

        def _xf_filter(args, line):
            if len(args) != 1:
                raise SdevError('xf_filter() takes 1 argument (pred)', line)
            pred = _as_fn(args[0], 'xf_filter() argument must be a function', line)
            def _xf(step_args, step_line):
                step = _as_fn(step_args[0], 'Transducer expects a step reducer function', step_line)
                return SdevBuiltin('xf_filter_step', lambda ra, rl: self._call_function(step, [ra[0], ra[1]], rl) if self._is_truthy(self._call_function(pred, [ra[1]], rl)) else ra[0])
            return SdevBuiltin('xf_filter_fn', _xf)
        builtins['xf_filter'] = SdevBuiltin('xf_filter', _xf_filter, 1, 1)

        def _xf_take(args, line):
            if len(args) != 1:
                raise SdevError('xf_take() takes 1 argument (n)', line)
            if not isinstance(args[0], (int, float)) or isinstance(args[0], bool):
                raise SdevError('xf_take() argument must be a number', line)
            count = args[0]
            def _xf(step_args, step_line):
                step = _as_fn(step_args[0], 'Transducer expects a step reducer function', step_line)
                state = {'rem': count}
                def _step(ra, rl):
                    if state['rem'] <= 0:
                        return {'__reduced__': True, 'value': ra[0]}
                    state['rem'] -= 1
                    nxt = self._call_function(step, [ra[0], ra[1]], rl)
                    if state['rem'] <= 0:
                        return {'__reduced__': True, 'value': nxt}
                    return nxt
                return SdevBuiltin('xf_take_step', _step)
            return SdevBuiltin('xf_take_fn', _xf)
        builtins['xf_take'] = SdevBuiltin('xf_take', _xf_take, 1, 1)

        def _transduce(args, line):
            if len(args) != 4:
                raise SdevError('transduce() takes 4 arguments (xform, reducer, init, collection)', line)
            raw_xf = args[0]
            reducer = _as_fn(args[1], 'transduce() reducer must be a function', line)
            acc = args[2]
            coll = args[3]
            if not isinstance(coll, list):
                raise SdevError('transduce() 4th argument must be a list', line)
            step_fn = reducer
            if isinstance(raw_xf, list):
                for xf in reversed(raw_xf):
                    _as_fn(xf, 'transduce() xform list must contain transducer functions', line)
                    step_fn = _as_fn(self._call_function(xf, [step_fn], line), 'Transducer did not return a step function', line)
            else:
                _as_fn(raw_xf, 'transduce() xform must be a transducer function or list', line)
                step_fn = _as_fn(self._call_function(raw_xf, [step_fn], line), 'Transducer did not return a step function', line)
            for item in coll:
                acc = self._call_function(step_fn, [acc, item], line)
                if isinstance(acc, dict) and acc.get('__reduced__'):
                    acc = acc.get('value')
                    break
            return acc
        builtins['transduce'] = SdevBuiltin('transduce', _transduce, 4, 4)

        def _attempt_result(args, line):
            if len(args) < 1:
                raise SdevError('attempt_result() takes at least 1 argument (fn, ...args)', line)
            fn = _as_fn(args[0], 'First argument to attempt_result() must be a function', line)
            try:
                val = self._call_function(fn, args[1:], line)
                return {'is_ok': True, 'is_err': False, 'val': val, 'err': None}
            except Exception as e:
                return {'is_ok': False, 'is_err': True, 'val': None, 'err': str(e)}
        builtins['attempt_result'] = SdevBuiltin('attempt_result', _attempt_result)

        def _try_catch_fn(args, line):
            if len(args) != 2:
                raise SdevError('try_catch_fn() takes 2 arguments (fn, onErr)', line)
            fn = _as_fn(args[0], 'First argument to try_catch_fn() must be a function', line)
            on_err = _as_fn(args[1], 'Second argument to try_catch_fn() must be a function', line)
            def _wrapped(inner, cl):
                try:
                    return self._call_function(fn, inner, cl)
                except Exception as e:
                    return self._call_function(on_err, [str(e)] + list(inner), cl)
            return SdevBuiltin('try_catch_fn', _wrapped)
        builtins['try_catch_fn'] = SdevBuiltin('try_catch_fn', _try_catch_fn, 2, 2)

        def _match_option(args, line):
            if len(args) != 3:
                raise SdevError('match_option() takes 3 arguments (opt, onSome, onNone)', line)
            opt, on_some, on_none = args[0], args[1], args[2]
            is_some = isinstance(opt, dict) and bool(opt.get('is_some') or opt.get('tag') == 'Some')
            if is_some:
                return self._call_function(on_some, [opt.get('val')], line) if self._is_callable_val(on_some) else on_some
            return self._call_function(on_none, [], line) if self._is_callable_val(on_none) else on_none
        builtins['match_option'] = SdevBuiltin('match_option', _match_option, 3, 3)

        def _match_result(args, line):
            if len(args) != 3:
                raise SdevError('match_result() takes 3 arguments (res, onOk, onErr)', line)
            res, on_ok, on_err = args[0], args[1], args[2]
            is_ok = isinstance(res, dict) and bool(res.get('is_ok') or res.get('tag') == 'Ok')
            if is_ok:
                return self._call_function(on_ok, [res.get('val')], line) if self._is_callable_val(on_ok) else on_ok
            err_val = res.get('err') if isinstance(res, dict) else None
            return self._call_function(on_err, [err_val], line) if self._is_callable_val(on_err) else on_err
        builtins['match_result'] = SdevBuiltin('match_result', _match_result, 3, 3)

        # ============= Feature-Oriented Programming (FOP) Builtins =============

        builtins['proceed'] = SdevBuiltin('proceed', lambda a, l: self._fop_call_proceed(a, l))
        builtins['original'] = SdevBuiltin('original', lambda a, l: self._fop_call_proceed(a, l))

        def _feature_define(args, line):
            if len(args) < 1 or len(args) > 2:
                raise SdevError('feature_define() takes 1-2 arguments (name, spec?)', line)
            name = str(args[0])
            spec = args[1] if (len(args) > 1 and isinstance(args[1], dict)) else {}
            reqs = [str(x) for x in spec.get('requires', [])] if isinstance(spec.get('requires'), list) else []
            excls = [str(x) for x in spec.get('excludes', [])] if isinstance(spec.get('excludes'), list) else []
            fields = dict(spec['fields']) if isinstance(spec.get('fields'), dict) else {}
            methods = {}
            if isinstance(spec.get('methods'), dict):
                for k, v in spec['methods'].items():
                    if self._is_callable_val(v):
                        methods[k] = v
            for k, v in spec.items():
                if k in reserved:
                    continue
                if self._is_callable_val(v):
                    methods[k] = v
                else:
                    fields[k] = v
            active = bool(spec.get('active'))
            feat = self._build_feature_obj(name, reqs, excls, fields, methods, [], active)
            self._fop['features'][name] = feat
            if active and name not in self._fop['active']:
                self._fop['active'].append(name)
            return feat
        builtins['feature_define'] = SdevBuiltin('feature_define', _feature_define, 1, 2)

        en_b = SdevBuiltin('enable_feature', lambda a, l: self._fop_enable(a[0], l), 1, 1)
        builtins['enable_feature'] = en_b
        builtins['feature_enable'] = en_b

        dis_b = SdevBuiltin('disable_feature', lambda a, l: self._fop_disable(a[0], l), 1, 1)
        builtins['disable_feature'] = dis_b
        builtins['feature_disable'] = dis_b

        tog_b = SdevBuiltin('toggle_feature', lambda a, l: self._fop_toggle(a[0], l), 1, 1)
        builtins['toggle_feature'] = tog_b
        builtins['feature_toggle'] = tog_b

        ise_b = SdevBuiltin('is_feature_enabled', lambda a, l: self._fop_is_enabled(a[0]), 1, 1)
        builtins['is_feature_enabled'] = ise_b
        builtins['feature_enabled'] = ise_b

        builtins['active_features'] = SdevBuiltin('active_features', lambda a, l: list(self._fop['active']), 0, 0)

        def _make_feature_context(feature_list, line):
            state = {'snap': None}
            def _on_enter(_a, _l):
                state['snap'] = self._fop_snapshot()
                try:
                    for f in feature_list:
                        self._fop_enable(f, line)
                except Exception:
                    if state['snap'] is not None:
                        self._fop_restore(state['snap'])
                    raise
                return feature_list
            def _on_exit(_a, _l):
                if state['snap'] is not None:
                    self._fop_restore(state['snap'])
                    state['snap'] = None
                return False
            return {
                '__feature_context__': True,
                'features': feature_list,
                'on_enter': SdevBuiltin('on_enter', _on_enter, 0, 0),
                'on_exit': SdevBuiltin('on_exit', _on_exit, 0, 1),
            }

        def _with_features(args, line):
            if len(args) < 1 or len(args) > 2:
                raise SdevError('with_features() takes 1 or 2 arguments (features, fn?)', line)
            flist = args[0] if isinstance(args[0], list) else [args[0]]
            if len(args) == 1:
                return _make_feature_context(flist, line)
            fn = _as_fn(args[1], 'Second argument to with_features() must be a function', line)
            snap = self._fop_snapshot()
            try:
                for f in flist:
                    self._fop_enable(f, line)
                return self._call_function(fn, [], line)
            finally:
                self._fop_restore(snap)
        builtins['with_features'] = SdevBuiltin('with_features', _with_features, 1, 2)

        def _feature_context(args, line):
            flist = args[0] if (len(args) == 1 and isinstance(args[0], list)) else list(args)
            return _make_feature_context(flist, line)
        builtins['feature_context'] = SdevBuiltin('feature_context', _feature_context)

        def _compose_features(args, line):
            items = args[0] if (len(args) == 1 and isinstance(args[0], list)) else list(args)
            if not items:
                return self._build_feature_obj('empty')
            feats = [_resolve_feat_obj(it, line) for it in items]
            names: List[str] = []
            reqs: List[str] = []
            excls: List[str] = []
            fields: Dict[str, Any] = {}
            methods: Dict[str, Any] = {}
            refinements: List[Any] = []
            for f in feats:
                names.append(f['name'])
                for r in f.get('requires', []):
                    if r not in reqs:
                        reqs.append(r)
                for e in f.get('excludes', []):
                    if e not in excls:
                        excls.append(e)
                fields.update(f.get('fields', {}))
                for mname, mfn in f.get('methods', {}).items():
                    if not self._is_callable_val(mfn):
                        continue
                    prev = methods.get(mname)
                    methods[mname] = self._fop_chain_method(prev, mfn)
                refinements.extend(f.get('refinements', []))
            reqs = [r for r in reqs if r not in names]
            for ex in excls:
                if ex in names:
                    raise SdevError(f"Cannot compose mutually excluding features including '{ex}'", line)
            return self._build_feature_obj('+'.join(names), reqs, excls, fields, methods, refinements, False)
        builtins['compose_features'] = SdevBuiltin('compose_features', _compose_features)

        def _apply_feature(args, line):
            if len(args) != 2:
                raise SdevError('apply_feature() takes 2 arguments (target, feature)', line)
            target = args[0]
            feat = _resolve_feat_obj(args[1], line)
            if isinstance(target, SdevClass):
                target.feature_layers.append({
                    'feature_name': None,
                    'methods': dict(feat.get('methods', {})),
                    'attrs': dict(feat.get('fields', {})),
                })
                return target
            if isinstance(target, dict):
                target.update(feat.get('fields', {}))
                for mname, mfn in feat.get('methods', {}).items():
                    if not self._is_callable_val(mfn):
                        continue
                    prev = target.get(mname)
                    prev_fn = prev if self._is_callable_val(prev) else None
                    wrapped = self._fop_chain_method(prev_fn, mfn)
                    def _bound_call(ca, cl, _w=wrapped, _m=mfn, _t=target):
                        needs_self = not isinstance(_m, (SdevUserFunc, SdevLambda)) or (len(_m.params) > len(ca)) or (bool(_m.params) and _m.params[0] == 'self')
                        pass_args = ca if (ca and ca[0] is _t) or not needs_self else [_t] + list(ca)
                        return _w.func(pass_args, cl)
                    target[mname] = SdevBuiltin(mname, _bound_call)
                return target
            raise SdevError('First argument to apply_feature() must be an object, instance, or class', line)
        builtins['apply_feature'] = SdevBuiltin('apply_feature', _apply_feature, 2, 2)

        def _refine_target(args, line):
            if len(args) != 2:
                raise SdevError('refine_target() takes 2 arguments (target, overrides)', line)
            target, overrides = args[0], args[1]
            if self._is_callable_val(target) and self._is_callable_val(overrides):
                return self._fop_chain_method(target, overrides)
            if isinstance(target, SdevClass) and isinstance(overrides, dict):
                mm = {}
                attrs = {}
                for k, v in overrides.items():
                    if self._is_callable_val(v):
                        mm[k] = v
                    else:
                        attrs[k] = v
                target.feature_layers.append({'feature_name': None, 'methods': mm, 'attrs': attrs})
                return target
            if isinstance(target, dict) and isinstance(overrides, dict):
                clone = dict(target)
                for k, v in overrides.items():
                    if self._is_callable_val(v):
                        prev = clone.get(k)
                        prev_fn = prev if self._is_callable_val(prev) else None
                        clone[k] = self._fop_chain_method(prev_fn, v)
                    else:
                        clone[k] = v
                return clone
            raise SdevError('refine_target() expects (fn, wrapper) or (object/class, overrides)', line)
        builtins['refine_target'] = SdevBuiltin('refine_target', _refine_target, 2, 2)

        def _feature_model(args, line):
            if len(args) < 1 or len(args) > 2:
                raise SdevError('feature_model() takes 1-2 arguments (name, config?)', line)
            name = str(args[0])
            cfg = args[1] if (len(args) > 1 and isinstance(args[1], dict)) else {}
            model = {
                '__feature_model__': True,
                'name': name,
                'features': [str(x) for x in cfg.get('features', [])] if isinstance(cfg.get('features'), list) else [],
                'mandatory': [str(x) for x in cfg.get('mandatory', [])] if isinstance(cfg.get('mandatory'), list) else [],
                'optional': [str(x) for x in cfg.get('optional', [])] if isinstance(cfg.get('optional'), list) else [],
                'requires': {},
                'excludes': {},
                'alternatives': [([str(x) for x in g] if isinstance(g, list) else []) for g in cfg.get('alternatives', [])] if isinstance(cfg.get('alternatives'), list) else [],
                'or_groups': [([str(x) for x in g] if isinstance(g, list) else []) for g in cfg.get('or_groups', [])] if isinstance(cfg.get('or_groups'), list) else [],
            }
            if isinstance(cfg.get('requires'), dict):
                for k, v in cfg['requires'].items():
                    model['requires'][str(k)] = [str(x) for x in v] if isinstance(v, list) else [str(v)]
            if isinstance(cfg.get('excludes'), dict):
                for k, v in cfg['excludes'].items():
                    model['excludes'][str(k)] = [str(x) for x in v] if isinstance(v, list) else [str(v)]
            if not model['features']:
                seen = []
                def _addf(x):
                    if x not in seen:
                        seen.append(x)
                for f in model['mandatory'] + model['optional']:
                    _addf(f)
                for g in model['alternatives'] + model['or_groups']:
                    for f in g:
                        _addf(f)
                for k, vs in model['requires'].items():
                    _addf(k)
                    for f in vs: _addf(f)
                for k, vs in model['excludes'].items():
                    _addf(k)
                    for f in vs: _addf(f)
                model['features'] = seen
            return model
        builtins['feature_model'] = SdevBuiltin('feature_model', _feature_model, 1, 2)

        def _feature_require(args, line):
            if len(args) != 2:
                raise SdevError('feature_require() takes 2 arguments (featureA, featureB)', line)
            a = self._fop_resolve_name(args[0], line)
            b = self._fop_resolve_name(args[1], line)
            lst = self._fop['requires'].setdefault(a, [])
            if b not in lst:
                lst.append(b)
            return True
        builtins['feature_require'] = SdevBuiltin('feature_require', _feature_require, 2, 2)

        def _feature_exclude(args, line):
            if len(args) != 2:
                raise SdevError('feature_exclude() takes 2 arguments (featureA, featureB)', line)
            a = self._fop_resolve_name(args[0], line)
            b = self._fop_resolve_name(args[1], line)
            la = self._fop['excludes'].setdefault(a, [])
            if b not in la: la.append(b)
            lb = self._fop['excludes'].setdefault(b, [])
            if a not in lb: lb.append(a)
            return True
        builtins['feature_exclude'] = SdevBuiltin('feature_exclude', _feature_exclude, 2, 2)

        def _validate_features(args, line):
            if len(args) < 1 or len(args) > 2:
                raise SdevError('validate_features() takes 1-2 arguments (modelOrSelection, selection?)', line)
            if len(args) == 1:
                if not isinstance(args[0], list):
                    raise SdevError('validate_features(selection) expects a list of feature names', line)
                sel = [x['name'] if isinstance(x, dict) and x.get('__feature__') else self._stringify(x) for x in args[0]]
                return self._fop_validate_selection(sel, None)
            if not isinstance(args[0], dict) or not args[0].get('__feature_model__'):
                raise SdevError('First argument to validate_features(model, selection) must be a feature_model', line)
            if not isinstance(args[1], list):
                raise SdevError('Second argument to validate_features(model, selection) must be a list', line)
            sel = [x['name'] if isinstance(x, dict) and x.get('__feature__') else self._stringify(x) for x in args[1]]
            return self._fop_validate_selection(sel, args[0])
        builtins['validate_features'] = SdevBuiltin('validate_features', _validate_features, 1, 2)

        def _resolve_features(args, line):
            if len(args) < 1 or len(args) > 2:
                raise SdevError('resolve_features() takes 1-2 arguments (selection, model?)', line)
            sel_raw = args[0]
            model = None
            if isinstance(args[0], dict) and args[0].get('__feature_model__') and len(args) > 1 and isinstance(args[1], list):
                model = args[0]
                sel_raw = args[1]
            elif len(args) == 2 and isinstance(args[1], dict) and args[1].get('__feature_model__'):
                model = args[1]
            if not isinstance(sel_raw, list):
                raise SdevError('resolve_features() expects a list of feature names', line)
            sel = [x['name'] if isinstance(x, dict) and x.get('__feature__') else self._stringify(x) for x in sel_raw]
            res = self._fop_validate_selection(sel, model)
            checked = self._fop_validate_selection(res['resolved'], model)
            conflicts = [e for e in checked['errors'] if e.startswith('Feature conflict:')]
            if conflicts:
                raise SdevError(conflicts[0], line)
            return res['resolved']
        builtins['resolve_features'] = SdevBuiltin('resolve_features', _resolve_features, 1, 2)
    
    def _get_type(self, value: Any) -> str:
        if value is None:
            return 'void'
        if isinstance(value, bool):
            return 'truth'
        if isinstance(value, (int, float)):
            return 'number'
        if isinstance(value, str):
            return 'text'
        if isinstance(value, list):
            return 'list'
        if isinstance(value, dict):
            return 'tome'
        if isinstance(value, (SdevBuiltin, SdevUserFunc, SdevLambda, SdevBoundMethod)):
            return 'conjuration'
        if isinstance(value, SdevClass):
            return 'essence'
        if isinstance(value, SdevInstance):
            return value.sdev_class.name
        if isinstance(value, SdevSet):
            return 'set'
        if isinstance(value, SdevMap):
            return 'map'
        if isinstance(value, SdevQueue):
            return 'queue'
        if isinstance(value, SdevStack):
            return 'stack'
        if isinstance(value, SdevLinkedList):
            return 'linkedlist'
        if isinstance(value, SdevSprite):
            return 'sprite'
        if isinstance(value, SdevVector2):
            return 'vector2'
        if isinstance(value, SdevPromise):
            return 'promise'
        return 'mystery'
    
    def _call_function(self, func: Any, args: List[Any], line: int) -> Any:
        if isinstance(func, SdevBuiltin):
            return func.func(args, line)
        if isinstance(func, SdevUserFunc):
            return self._call_user_func(func, args, line)
        if isinstance(func, SdevLambda):
            return self._call_lambda(func, args, line)
        if isinstance(func, SdevBoundMethod):
            return self._call_bound_method(func, args, line)
        if isinstance(func, SdevAsyncFunc):
            return self._call_async_func(func, args, line)
        raise SdevError('Cannot call non-function', line)
    
    def _call_bound_method(self, bound: SdevBoundMethod, args: List[Any], line: int) -> Any:
        method = bound.method
        instance = bound.instance
        if len(args) > len(method.params):
            raise SdevError(f"Method '{method.name}' expects at most {len(method.params)} args, got {len(args)}", line)
        method_env = Environment(method.closure)
        method_env.define('self', instance)
        for i, param in enumerate(method.params):
            if i < len(args):
                method_env.define(param, args[i])
            else:
                method_env.define(param, None)
        try:
            self._execute(method.body, method_env)
            return None
        except ReturnException as e:
            return e.value
    
    def _call_async_func(self, func: SdevAsyncFunc, args: List[Any], line: int) -> SdevPromise:
        if len(args) != len(func.params):
            raise SdevError(f"Async function '{func.name}' expects {len(func.params)} args, got {len(args)}", line)
        func_env = Environment(func.closure)
        for i, param in enumerate(func.params):
            func_env.define(param, args[i])
        promise = SdevPromise()
        try:
            result = None
            try:
                self._execute(func.body, func_env)
            except ReturnException as e:
                result = e.value
            promise.value = result
            promise.resolved = True
        except SdevError as e:
            promise.error = str(e)
            promise.resolved = True
        return promise
    
    def _call_user_func(self, func: SdevUserFunc, args: List[Any], line: int) -> Any:
        if len(args) > len(func.params):
            raise SdevError(f"Function '{func.name}' expects at most {len(func.params)} arguments, got {len(args)}", line)
        func_env = Environment(func.closure)
        for i, param in enumerate(func.params):
            if i < len(args):
                func_env.define(param, args[i])
            else:
                func_env.define(param, None)  # Default to void for missing args
        try:
            self._execute(func.body, func_env)
            return None
        except ReturnException as e:
            return e.value
    
    def _call_lambda(self, func: SdevLambda, args: List[Any], line: int) -> Any:
        if len(args) > len(func.params):
            raise SdevError(f"Lambda expects at most {len(func.params)} arguments, got {len(args)}", line)
        lambda_env = Environment(func.closure)
        for i, param in enumerate(func.params):
            if i < len(args):
                lambda_env.define(param, args[i])
            else:
                lambda_env.define(param, None)
        try:
            return self._execute(func.body, lambda_env)
        except ReturnException as e:
            return e.value
    
    def interpret(self, program: Program) -> Any:
        result = None
        for stmt in program.statements:
            result = self._execute(stmt, self.global_env)
        return result
    
    def _execute(self, node: ASTNode, env: Environment) -> Any:
        if isinstance(node, Program):
            result = None
            for stmt in node.statements:
                result = self._execute(stmt, env)
            return result
        
        if isinstance(node, NumberLiteral):
            return node.value
        if isinstance(node, StringLiteral):
            return node.value
        if isinstance(node, BooleanLiteral):
            return node.value
        if isinstance(node, NullLiteral):
            return None
        if isinstance(node, Identifier):
            return env.get(node.name, node.line)
        
        if isinstance(node, BinaryExpr):
            return self._execute_binary(node, env)
        if isinstance(node, UnaryExpr):
            return self._execute_unary(node, env)
        if isinstance(node, CallExpr):
            return self._execute_call(node, env)
        if isinstance(node, IndexExpr):
            return self._execute_index(node, env)
        if isinstance(node, SliceExpr):
            return self._execute_slice(node, env)
        if isinstance(node, MemberExpr):
            return self._execute_member(node, env)
        if isinstance(node, ArrayLiteral):
            return [self._execute(el, env) for el in node.elements]
        if isinstance(node, DictLiteral):
            return self._execute_dict(node, env)
        if isinstance(node, LambdaExpr):
            return SdevLambda(node.params, node.body, env)
        
        # OOP Nodes
        if isinstance(node, SelfExpr):
            return env.get('self', node.line)
        if isinstance(node, SuperExpr):
            instance = env.get('self', node.line)
            if not isinstance(instance, SdevInstance):
                raise SdevError("'super' can only be used inside a class method", node.line)
            parent = instance.sdev_class.parent
            if not parent:
                raise SdevError("Class has no parent", node.line)
            if node.method and node.args is not None:
                method = parent.methods.get(node.method)
                if not method:
                    raise SdevError(f"Parent has no method '{node.method}'", node.line)
                args = [self._execute(a, env) for a in node.args]
                bound = SdevBoundMethod(instance, method)
                return self._call_bound_method(bound, args, node.line)
            return parent
        if isinstance(node, NewExpr):
            return self._execute_new(node, env)
        if isinstance(node, ClassDeclaration):
            return self._execute_class_decl(node, env)
        if isinstance(node, AsyncFuncDeclaration):
            return self._execute_async_decl(node, env)
        if isinstance(node, AwaitExpr):
            result = self._execute(node.expression, env)
            if isinstance(result, SdevPromise):
                if result.error:
                    raise SdevError(result.error, node.line)
                return result.value
            return result
        if isinstance(node, SpawnExpr):
            results = [self._execute(e, env) for e in node.expressions]
            return results
        
        if isinstance(node, LetStatement):
            value = self._execute(node.value, env)
            if node.is_fixed:
                env.define_fixed(node.name, value)
            else:
                env.define(node.name, value)
            return None
        if isinstance(node, AssignStatement):
            value = self._execute(node.value, env)
            env.set(node.name, value, node.line)
            return value
        if isinstance(node, IndexAssignStatement):
            return self._execute_index_assign(node, env)
        if isinstance(node, MemberAssignStatement):
            return self._execute_member_assign(node, env)
        if isinstance(node, IfStatement):
            return self._execute_if(node, env)
        if isinstance(node, WhileStatement):
            return self._execute_while(node, env)
        if isinstance(node, ForInStatement):
            return self._execute_for_in(node, env)
        if isinstance(node, TryStatement):
            return self._execute_try(node, env)
        if isinstance(node, RaiseStatement):
            if node.error is None:
                raise SdevError('re-raise outside of a rescue block', node.line)
            value = self._execute(node.error, env)
            raise SdevRaise(value, self._stringify(value), node.line)
        if isinstance(node, FeatureDeclaration):
            return self._execute_feature_decl(node, env)
        if isinstance(node, RefineDeclaration):
            self._execute_refine_decl(node, env, None)
            return None
        if isinstance(node, WithStatement):
            return self._execute_with_stmt(node, env)
        if isinstance(node, FuncDeclaration):
            return self._execute_func_decl(node, env)
        if isinstance(node, ReturnStatement):
            value = self._execute(node.value, env) if node.value else None
            raise ReturnException(value)
        if isinstance(node, BreakStatement):
            raise BreakException()
        if isinstance(node, ContinueStatement):
            raise ContinueException()
        if isinstance(node, BlockStatement):
            return self._execute_block(node, env)
        if isinstance(node, ExpressionStatement):
            return self._execute(node.expression, env)
        
        raise SdevError(f"Unknown node type: {type(node).__name__}", getattr(node, 'line', 0))
    
    def _execute_class_decl(self, node: ClassDeclaration, env: Environment) -> None:
        parent = None
        if node.parent:
            parent = env.get(node.parent, node.line)
            if not isinstance(parent, SdevClass):
                raise SdevError(f"'{node.parent}' is not a class", node.line)
        
        methods = {}
        for m in node.methods:
            methods[m.name] = SdevMethod(m.name, m.params, m.body, m.is_private, env)
        
        static_methods = {}
        for m in node.static_methods:
            static_methods[m.name] = SdevMethod(m.name, m.params, m.body, m.is_private, env)
        
        constructor = None
        if node.constructor:
            c = node.constructor
            constructor = SdevMethod(c.name, c.params, c.body, c.is_private, env)
        
        sdev_class = SdevClass(node.name, parent, methods, static_methods, constructor)
        env.define(node.name, sdev_class)
    
    def _instantiate_class(self, sdev_class: SdevClass, args: List[Any], line: int) -> SdevInstance:
        mro: List[SdevClass] = []
        cur: Optional[SdevClass] = sdev_class
        while cur is not None:
            mro.append(cur)
            cur = cur.parent
        mro.reverse()

        fields: Dict[str, Any] = {}
        for c in mro:
            for k, v in c.fields.items():
                fields[k] = v
            for layer in c.feature_layers:
                fname = layer.get('feature_name')
                if fname is None or self._fop_is_enabled(fname):
                    for k, v in layer.get('attrs', {}).items():
                        fields[k] = v

        instance = SdevInstance(sdev_class, fields)
        init_fn = self._resolve_active_method(sdev_class, instance, 'init')
        if init_fn is None and sdev_class.constructor:
            init_fn = SdevBoundMethod(instance, sdev_class.constructor)
        if init_fn is not None:
            self._call_function(init_fn, args, line)
        return instance

    def _execute_new(self, node: NewExpr, env: Environment) -> SdevInstance:
        sdev_class = env.get(node.class_name, node.line)
        if not isinstance(sdev_class, SdevClass):
            raise SdevError(f"'{node.class_name}' is not a class", node.line)
        args = [self._execute(a, env) for a in node.args]
        return self._instantiate_class(sdev_class, args, node.line)
    
    def _execute_async_decl(self, node: AsyncFuncDeclaration, env: Environment) -> None:
        func = SdevAsyncFunc(node.name, node.params, node.body, env)
        env.define(node.name, func)
    
    def _execute_binary(self, node: BinaryExpr, env: Environment) -> Any:
        # Short-circuit for also/either
        if node.operator == 'also':
            left = self._execute(node.left, env)
            if not self._is_truthy(left):
                return left
            return self._execute(node.right, env)
        if node.operator == 'either':
            left = self._execute(node.left, env)
            if self._is_truthy(left):
                return left
            return self._execute(node.right, env)
        
        left = self._execute(node.left, env)
        right = self._execute(node.right, env)
        
        op = node.operator
        if op == 'in':
            if isinstance(right, str):
                return self._stringify(left) in right
            if isinstance(right, (list, dict)):
                return left in right
            raise SdevError("'through' needs a list, text, or tome on the right", node.line)
        if op == '+':
            if isinstance(left, (int, float)) and isinstance(right, (int, float)):
                return left + right
            if isinstance(left, str) or isinstance(right, str):
                return self._stringify(left) + self._stringify(right)
            if isinstance(left, list) and isinstance(right, list):
                return left + right
            raise SdevError("Cannot use '+' with these types", node.line)
        if op == '-':
            if isinstance(left, (int, float)) and isinstance(right, (int, float)):
                return left - right
            raise SdevError("Cannot use '-' with non-numbers", node.line)
        if op == '*':
            if isinstance(left, (int, float)) and isinstance(right, (int, float)):
                return left * right
            if isinstance(left, str) and isinstance(right, (int, float)):
                return left * int(right)
            if isinstance(left, (int, float)) and isinstance(right, str):
                return right * int(left)
            if isinstance(left, list) and isinstance(right, (int, float)):
                return left * int(right)
            raise SdevError("Cannot use '*' with these types", node.line)
        if op == '/':
            if isinstance(left, (int, float)) and isinstance(right, (int, float)):
                if right == 0:
                    raise SdevError('Division by zero', node.line)
                return left / right
            raise SdevError("Cannot use '/' with non-numbers", node.line)
        if op == '%':
            if isinstance(left, (int, float)) and isinstance(right, (int, float)):
                return left % right
            raise SdevError("Cannot use '%' with non-numbers", node.line)
        if op == '^':
            if isinstance(left, (int, float)) and isinstance(right, (int, float)):
                return left ** right
            raise SdevError("Cannot use '^' with non-numbers", node.line)
        if op == '<':
            try:
                return left < right
            except TypeError:
                raise SdevError(f"Cannot compare {self._get_type(left)} with {self._get_type(right)}", node.line)
        if op == '>':
            try:
                return left > right
            except TypeError:
                raise SdevError(f"Cannot compare {self._get_type(left)} with {self._get_type(right)}", node.line)
        if op == '<=':
            try:
                return left <= right
            except TypeError:
                raise SdevError(f"Cannot compare {self._get_type(left)} with {self._get_type(right)}", node.line)
        if op == '>=':
            try:
                return left >= right
            except TypeError:
                raise SdevError(f"Cannot compare {self._get_type(left)} with {self._get_type(right)}", node.line)
        if op == 'equals':
            return self._is_equal(left, right)
        if op == 'differs' or op == '<>':
            return not self._is_equal(left, right)
        if op == '<<':
            if self._is_callable_val(left) or self._is_callable_val(right):
                return SdevBuiltin('composed_rtl', lambda ca, cl: self._call_function(left, [self._call_function(right, ca, cl)], cl))
            if isinstance(left, (int, float)) and isinstance(right, (int, float)):
                return int(left) << int(right)
            raise SdevError("Cannot use '<<' with these types", node.line)
        if op == '>>':
            if self._is_callable_val(left) or self._is_callable_val(right):
                return SdevBuiltin('composed_ltr', lambda ca, cl: self._call_function(right, [self._call_function(left, ca, cl)], cl))
            if isinstance(left, (int, float)) and isinstance(right, (int, float)):
                return int(left) >> int(right)
            raise SdevError("Cannot use '>>' with these types", node.line)
        
        raise SdevError(f"Unknown operator: {op}", node.line)
    
    def _execute_unary(self, node: UnaryExpr, env: Environment) -> Any:
        operand = self._execute(node.operand, env)
        
        if node.operator == '-':
            if not isinstance(operand, (int, float)):
                raise SdevError("Cannot negate non-number", node.line)
            return -operand
        if node.operator == 'isnt':
            return not self._is_truthy(operand)
        
        raise SdevError(f"Unknown unary operator: {node.operator}", node.line)
    
    def _execute_call(self, node: CallExpr, env: Environment) -> Any:
        callee = self._execute(node.callee, env)
        args = [self._execute(arg, env) for arg in node.args]
        
        if isinstance(callee, SdevBuiltin):
            return callee.func(args, node.line)
        if isinstance(callee, SdevUserFunc):
            return self._call_user_func(callee, args, node.line)
        if isinstance(callee, SdevLambda):
            return self._call_lambda(callee, args, node.line)
        if isinstance(callee, SdevBoundMethod):
            return self._call_bound_method(callee, args, node.line)
        if isinstance(callee, SdevAsyncFunc):
            return self._call_async_func(callee, args, node.line)
        if isinstance(callee, SdevClass):
            # Calling a class as a constructor (alternative to 'new')
            return self._instantiate_class(callee, args, node.line)
        
        raise SdevError(f'Cannot call {self._get_type(callee)} as a function', node.line)
    
    def _execute_index(self, node: IndexExpr, env: Environment) -> Any:
        obj = self._execute(node.obj, env)
        index = self._execute(node.index, env)
        
        if isinstance(obj, list):
            if not isinstance(index, (int, float)):
                raise SdevError('List index must be a number', node.line)
            idx = int(index)
            if idx < -len(obj) or idx >= len(obj):
                raise SdevError('List index out of bounds', node.line)
            return obj[idx]
        
        if isinstance(obj, str):
            if not isinstance(index, (int, float)):
                raise SdevError('String index must be a number', node.line)
            idx = int(index)
            if idx < -len(obj) or idx >= len(obj):
                raise SdevError('String index out of bounds', node.line)
            return obj[idx]
        
        if isinstance(obj, dict):
            key = self._stringify(index) if not isinstance(index, str) else index
            return obj.get(key)
        
        raise SdevError('Cannot index this type', node.line)
    
    def _execute_slice(self, node: SliceExpr, env: Environment) -> Any:
        obj = self._execute(node.obj, env)
        start = self._execute(node.start, env) if node.start else None
        end = self._execute(node.end, env) if node.end else None
        step = self._execute(node.step, env) if node.step else None
        
        if isinstance(obj, (list, str)):
            start = int(start) if start is not None else None
            end = int(end) if end is not None else None
            step = int(step) if step is not None else None
            return obj[start:end:step]
        
        raise SdevError('Cannot slice this type', node.line)
    
    def _execute_member(self, node: MemberExpr, env: Environment) -> Any:
        obj = self._execute(node.obj, env)
        prop = node.property
        
        if isinstance(obj, dict):
            return obj.get(prop)
        
        if isinstance(obj, SdevInstance):
            if prop in obj.fields:
                return obj.fields[prop]
            # Look for method in class hierarchy + active feature layers
            method = self._resolve_active_method(obj.sdev_class, obj, prop)
            if method is not None:
                return method
            # Check active feature layer attributes across MRO
            cur_c: Optional[SdevClass] = obj.sdev_class
            while cur_c is not None:
                for layer in reversed(cur_c.feature_layers):
                    fname = layer.get('feature_name')
                    if fname is None or self._fop_is_enabled(fname):
                        if prop in layer.get('attrs', {}):
                            return layer['attrs'][prop]
                cur_c = cur_c.parent
            raise SdevError(f"Instance has no property '{prop}'", node.line)
        
        if isinstance(obj, SdevClass):
            # Static method access
            if prop in obj.static_methods:
                return obj.static_methods[prop]
            raise SdevError(f"Class '{obj.name}' has no static method '{prop}'", node.line)
        
        # Data structure methods
        if isinstance(obj, SdevSet):
            if prop == 'add': return SdevBuiltin('add', lambda a,l: (obj.add(a[0]), obj)[1], 1, 1)
            if prop == 'remove': return SdevBuiltin('remove', lambda a,l: (obj.remove(a[0]), obj)[1], 1, 1)
            if prop == 'has': return SdevBuiltin('has', lambda a,l: obj.has(a[0]), 1, 1)
            if prop == 'size': return SdevBuiltin('size', lambda a,l: obj.size(), 0, 0)
            if prop == 'values': return SdevBuiltin('values', lambda a,l: obj.values(), 0, 0)
        if isinstance(obj, SdevMap):
            if prop == 'set': return SdevBuiltin('set', lambda a,l: (obj.set(a[0], a[1]), obj)[1], 2, 2)
            if prop == 'get': return SdevBuiltin('get', lambda a,l: obj.get(a[0], a[1] if len(a)>1 else None), 1, 2)
            if prop == 'has': return SdevBuiltin('has', lambda a,l: obj.has(a[0]), 1, 1)
            if prop == 'keys': return SdevBuiltin('keys', lambda a,l: obj.keys(), 0, 0)
            if prop == 'values': return SdevBuiltin('values', lambda a,l: obj.values(), 0, 0)
            if prop == 'size': return SdevBuiltin('size', lambda a,l: obj.size(), 0, 0)
        if isinstance(obj, SdevQueue):
            if prop == 'enqueue': return SdevBuiltin('enqueue', lambda a,l: (obj.enqueue(a[0]), obj)[1], 1, 1)
            if prop == 'dequeue': return SdevBuiltin('dequeue', lambda a,l: obj.dequeue(), 0, 0)
            if prop == 'peek': return SdevBuiltin('peek', lambda a,l: obj.peek(), 0, 0)
            if prop == 'size': return SdevBuiltin('size', lambda a,l: obj.size(), 0, 0)
            if prop == 'isEmpty': return SdevBuiltin('isEmpty', lambda a,l: obj.isEmpty(), 0, 0)
        if isinstance(obj, SdevStack):
            if prop == 'push': return SdevBuiltin('push', lambda a,l: (obj.push(a[0]), obj)[1], 1, 1)
            if prop == 'pop': return SdevBuiltin('pop', lambda a,l: obj.pop(), 0, 0)
            if prop == 'peek': return SdevBuiltin('peek', lambda a,l: obj.peek(), 0, 0)
            if prop == 'size': return SdevBuiltin('size', lambda a,l: obj.size(), 0, 0)
        if isinstance(obj, SdevLinkedList):
            if prop == 'append': return SdevBuiltin('append', lambda a,l: (obj.append(a[0]), obj)[1], 1, 1)
            if prop == 'prepend': return SdevBuiltin('prepend', lambda a,l: (obj.prepend(a[0]), obj)[1], 1, 1)
            if prop == 'toList': return SdevBuiltin('toList', lambda a,l: obj.toList(), 0, 0)
            if prop == 'size': return SdevBuiltin('size', lambda a,l: obj.size(), 0, 0)
        if isinstance(obj, SdevSprite):
            if prop in ('x','y','width','height','color','velocity_x','velocity_y','visible','rotation','scale','tag'):
                return getattr(obj, prop)
            if prop == 'move': return SdevBuiltin('move', lambda a,l: (obj.move(a[0],a[1]), obj)[1], 2, 2)
            if prop == 'moveTo': return SdevBuiltin('moveTo', lambda a,l: (obj.moveTo(a[0],a[1]), obj)[1], 2, 2)
            if prop == 'update': return SdevBuiltin('update', lambda a,l: (obj.update(), obj)[1], 0, 0)
        if isinstance(obj, SdevVector2):
            if prop == 'x': return obj.x
            if prop == 'y': return obj.y
            if prop == 'magnitude': return SdevBuiltin('magnitude', lambda a,l: obj.magnitude(), 0, 0)
            if prop == 'normalize': return SdevBuiltin('normalize', lambda a,l: obj.normalize(), 0, 0)
            if prop == 'add': return SdevBuiltin('add', lambda a,l: obj.add(a[0]), 1, 1)
            if prop == 'sub': return SdevBuiltin('sub', lambda a,l: obj.sub(a[0]), 1, 1)
            if prop == 'scale': return SdevBuiltin('scale', lambda a,l: obj.scale(a[0]), 1, 1)
            if prop == 'dot': return SdevBuiltin('dot', lambda a,l: obj.dot(a[0]), 1, 1)
            if prop == 'distance': return SdevBuiltin('distance', lambda a,l: obj.distance(a[0]), 1, 1)
            if prop == 'angle': return SdevBuiltin('angle', lambda a,l: obj.angle(), 0, 0)
            if prop == 'rotate': return SdevBuiltin('rotate', lambda a,l: obj.rotate(a[0]), 1, 1)
        
        # List methods
        if isinstance(obj, list):
            if prop == 'length': return len(obj)
            if prop == 'push': return SdevBuiltin('push', lambda a,l: (obj.append(a[0]), obj)[1], 1, 1)
            if prop == 'pop': return SdevBuiltin('pop', lambda a,l: obj.pop() if obj else None, 0, 0)
            if prop == 'first': return obj[0] if obj else None
            if prop == 'last': return obj[-1] if obj else None
            if prop == 'isEmpty': return len(obj) == 0
        
        # String methods
        if isinstance(obj, str):
            if prop == 'length': return len(obj)
            if prop == 'upper': return SdevBuiltin('upper', lambda a,l: obj.upper(), 0, 0)
            if prop == 'lower': return SdevBuiltin('lower', lambda a,l: obj.lower(), 0, 0)
            if prop == 'trim': return SdevBuiltin('trim', lambda a,l: obj.strip(), 0, 0)
            if prop == 'split': return SdevBuiltin('split', lambda a,l: obj.split(a[0] if a else None), 0, 1)
            if prop == 'chars': return list(obj)
        
        raise SdevError(f'Cannot access property "{prop}" on {self._get_type(obj)}', node.line)
    
    def _execute_dict(self, node: DictLiteral, env: Environment) -> Dict[str, Any]:
        result = {}
        for key_node, value_node in node.entries:
            key = self._execute(key_node, env)
            value = self._execute(value_node, env)
            result[self._stringify(key)] = value
        return result
    
    def _execute_index_assign(self, node: IndexAssignStatement, env: Environment) -> Any:
        obj = self._execute(node.obj, env)
        index = self._execute(node.index, env)
        value = self._execute(node.value, env)
        
        if isinstance(obj, list):
            if not isinstance(index, (int, float)):
                raise SdevError('List index must be a number', node.line)
            idx = int(index)
            if idx < -len(obj) or idx >= len(obj):
                raise SdevError('List index out of bounds', node.line)
            obj[idx] = value
            return value
        
        if isinstance(obj, dict):
            key = self._stringify(index) if not isinstance(index, str) else index
            obj[key] = value
            return value
        
        raise SdevError('Cannot assign to index of this type', node.line)
    
    def _execute_member_assign(self, node: MemberAssignStatement, env: Environment) -> Any:
        obj = self._execute(node.obj, env)
        value = self._execute(node.value, env)
        
        if isinstance(obj, dict):
            obj[node.property] = value
            return value
        
        if isinstance(obj, SdevInstance):
            obj.fields[node.property] = value
            return value
        
        if isinstance(obj, SdevSprite):
            if hasattr(obj, node.property):
                setattr(obj, node.property, value)
                return value
        
        raise SdevError('Cannot assign property on this type', node.line)
    
    def _execute_if(self, node: IfStatement, env: Environment) -> Any:
        condition = self._execute(node.condition, env)
        
        if self._is_truthy(condition):
            return self._execute(node.then_branch, env)
        elif node.else_branch:
            return self._execute(node.else_branch, env)
        
        return None
    
    def _execute_while(self, node: WhileStatement, env: Environment) -> Any:
        result = None
        iterations = 0
        
        while self._is_truthy(self._execute(node.condition, env)):
            try:
                result = self._execute(node.body, env)
            except BreakException:
                break
            except ContinueException:
                pass
            
            iterations += 1
            if iterations > self.max_iterations:
                raise SdevError('Maximum loop iterations exceeded (possible infinite loop)', node.line)
        
        return result
    
    def _execute_for_in(self, node: ForInStatement, env: Environment) -> Any:
        iterable = self._execute(node.iterable, env)
        result = None
        
        if not isinstance(iterable, (list, str, dict)):
            raise SdevError('Can only iterate over list, text, or tome', node.line)
        
        items = iterable
        if isinstance(iterable, dict):
            items = list(iterable.keys())
        
        broke = False
        for item in items:
            loop_env = Environment(env)
            if node.var_names:
                if not isinstance(item, (list, tuple)) or len(item) != len(node.var_names):
                    raise SdevError(f'Cannot unpack {self._stringify(item)} into {len(node.var_names)} names', node.line)
                for name, value in zip(node.var_names, item):
                    loop_env.define(name, value)
            else:
                loop_env.define(node.var_name, item)
            try:
                result = self._execute(node.body, loop_env)
            except BreakException:
                broke = True
                break
            except ContinueException:
                continue
        
        if not broke and node.else_block is not None:
            self._execute(node.else_block, env)
        return result
    
    def _execute_try(self, node: TryStatement, env: Environment) -> Any:
        try:
            try:
                return self._execute(node.try_block, env)
            except SdevError as e:
                if node.catch_block:
                    catch_env = Environment(env)
                    if node.error_var:
                        catch_env.define(node.error_var, e.value if isinstance(e, SdevRaise) else str(e))
                    return self._execute(node.catch_block, catch_env)
                if node.finally_block is not None:
                    raise
                return None
        finally:
            if node.finally_block is not None:
                self._execute(node.finally_block, env)
    
    def _match_param_pattern(self, pat: Any, val: Any, env: Environment, line: int) -> bool:
        if pat is None:
            return True
        kind = pat[0]
        if kind == 'wild':
            return True
        if kind == 'cap':
            env.define(pat[1], val)
            return True
        if kind == 'lit':
            lit_val = self._execute(pat[1], env)
            if isinstance(val, bool) != isinstance(lit_val, bool):
                return False
            return self._is_equal(val, lit_val)
        if kind == 'seq':
            elems, rest_name = pat[1], pat[2]
            if not isinstance(val, list):
                return False
            if rest_name is not None:
                if len(val) < len(elems):
                    return False
            else:
                if len(val) != len(elems):
                    return False
            for i, sub_p in enumerate(elems):
                if not self._match_param_pattern(sub_p, val[i], env, line):
                    return False
            if rest_name is not None:
                env.define(rest_name, val[len(elems):])
            return True
        if kind == 'map':
            entries = pat[1]
            if not isinstance(val, dict):
                return False
            for k_expr, sub_p in entries:
                k_val = self._execute(k_expr, env)
                key = k_val if isinstance(k_val, str) else self._stringify(k_val)
                if key not in val:
                    return False
                if not self._match_param_pattern(sub_p, val[key], env, line):
                    return False
            return True
        if kind == 'adt':
            cname, sub_pats = pat[1], pat[2]
            if cname == 'Some':
                if not isinstance(val, dict) or not (val.get('is_some') or val.get('tag') == 'Some'):
                    return False
                if len(sub_pats) > 0 and not self._match_param_pattern(sub_pats[0], val.get('val'), env, line):
                    return False
                return True
            if cname == 'None':
                if val is None and not sub_pats:
                    return True
                if isinstance(val, dict) and (val.get('is_none') or val.get('tag') == 'None') and not sub_pats:
                    return True
                return False
            if cname == 'Ok':
                if not isinstance(val, dict) or not (val.get('is_ok') or val.get('tag') == 'Ok'):
                    return False
                if len(sub_pats) > 0 and not self._match_param_pattern(sub_pats[0], val.get('val'), env, line):
                    return False
                return True
            if cname == 'Err':
                if not isinstance(val, dict) or not (val.get('is_err') or val.get('tag') == 'Err'):
                    return False
                if len(sub_pats) > 0 and not self._match_param_pattern(sub_pats[0], val.get('err'), env, line):
                    return False
                return True
            if isinstance(val, dict) and (val.get('tag') == cname or val.get('type') == cname):
                if not sub_pats:
                    return True
                if len(sub_pats) == 1:
                    inner_v = val.get('val') if 'val' in val else val.get('value')
                    return self._match_param_pattern(sub_pats[0], inner_v, env, line)
                return False
            return False
        return False

    def _execute_func_decl(self, node: FuncDeclaration, env: Environment) -> None:
        has_patterns = bool(node.pattern_params and any(p is not None for p in node.pattern_params))
        has_clause_spec = has_patterns or (node.guard is not None)
        existing = env.values.get(node.name)
        existing_clauses = getattr(existing, '_clauses', None) if isinstance(existing, SdevBuiltin) else None

        if not has_clause_spec and existing_clauses is None:
            func = SdevUserFunc(node.name, node.params, node.body, env)
            env.define(node.name, func)
            return None

        def _clause_runner(args: List[Any], call_line: int):
            if len(args) > len(node.params):
                return (False, None)
            clause_env = Environment(env)
            for i, p_name in enumerate(node.params):
                arg_val = args[i] if i < len(args) else None
                pat = node.pattern_params[i] if (node.pattern_params and i < len(node.pattern_params)) else None
                if pat is not None:
                    if not self._match_param_pattern(pat, arg_val, clause_env, call_line):
                        return (False, None)
                else:
                    clause_env.define(p_name, arg_val)
            if node.guard is not None:
                if not self._is_truthy(self._execute(node.guard, clause_env)):
                    return (False, None)
            try:
                self._execute(node.body, clause_env)
                return (True, None)
            except ReturnException as e:
                return (True, e.value)

        if existing_clauses is not None:
            existing_clauses.append(_clause_runner)
            return None

        clauses = [_clause_runner]
        def _dispatch(args: List[Any], call_line: int):
            for c in clauses:
                matched, val = c(args, call_line)
                if matched:
                    return val
            raise SdevError(f"No matching clause for function '{node.name}'", call_line)

        dispatcher = SdevBuiltin(node.name, _dispatch)
        dispatcher._clauses = clauses
        env.define(node.name, dispatcher)
        return None

    def _execute_feature_decl(self, node: FeatureDeclaration, env: Environment) -> dict:
        feat_env = Environment(env)
        fields: Dict[str, Any] = {}
        methods: Dict[str, Any] = {}
        refinements: List[Any] = []

        for field_stmt in node.fields:
            val = self._execute(field_stmt.value, feat_env)
            fields[field_stmt.name] = val
            feat_env.define(field_stmt.name, val)

        for method_decl in node.methods:
            self._execute_func_decl(method_decl, feat_env)
            fn_val = feat_env.get(method_decl.name, method_decl.line)
            methods[method_decl.name] = fn_val

        for stmt in node.statements:
            self._execute(stmt, feat_env)

        for ref in node.refinements:
            refinements.append(self._execute_refine_decl(ref, feat_env, node.name))

        feat = self._build_feature_obj(
            node.name,
            node.requires,
            node.excludes,
            fields,
            methods,
            refinements,
            False,
        )
        self._fop['features'][node.name] = feat
        env.define(node.name, feat)
        return feat

    def _execute_refine_decl(self, node: RefineDeclaration, env: Environment, owner_feature_name: Optional[str]) -> dict:
        if node.is_function_refine:
            existing = env.get(node.target_name, node.line) if env.has(node.target_name) else None
            if existing is None or not self._is_callable_val(existing):
                raise SdevError(f"Cannot refine unknown or non-function '{node.target_name}'", node.line)
            layer_fn = SdevUserFunc(f"{node.target_name}#refine", node.params, node.body, env)
            if not isinstance(existing, SdevBuiltin) or not hasattr(existing, '_fop_layers'):
                base_fn = existing
                layers: List[dict] = []
                def _fop_dispatch(ca, cl, _base=base_fn, _layers=layers):
                    active = [l for l in _layers if l['feature_name'] is None or self._fop_is_enabled(l['feature_name'])]
                    if not active:
                        return self._call_function(_base, ca, cl)
                    runner = _base
                    for l in active:
                        runner = self._fop_chain_method(runner, l['fn'])
                    return self._call_function(runner, ca, cl)
                disp = SdevBuiltin(node.target_name, _fop_dispatch)
                disp._fop_layers = layers
                env.set(node.target_name, disp, node.line)
                existing = disp
            existing._fop_layers.append({'feature_name': owner_feature_name, 'fn': layer_fn})
            return {
                'target_name': node.target_name,
                'is_function_refine': True,
                'fields': {},
                'methods': {},
                'fn_wrapper': layer_fn,
            }

        klass_val = env.get(node.target_name, node.line) if env.has(node.target_name) else None
        if not isinstance(klass_val, SdevClass):
            raise SdevError(f"Cannot refine unknown or non-class '{node.target_name}'", node.line)
        attrs: Dict[str, Any] = {}
        for fstmt in node.fields:
            attrs[fstmt.name] = self._execute(fstmt.value, env)
        methods: Dict[str, SdevMethod] = {}
        for m in node.methods:
            methods[m.name] = SdevMethod(m.name, m.params, m.body, m.is_private, env)
        klass_val.feature_layers.append({
            'feature_name': owner_feature_name,
            'methods': methods,
            'attrs': attrs,
        })
        return {
            'target_name': node.target_name,
            'is_function_refine': False,
            'fields': attrs,
            'methods': methods,
        }

    def _execute_with_stmt(self, node: WithStatement, env: Environment) -> Any:
        scope = Environment(env)
        opened: List[Any] = []
        def _get_enter(mgr: Any):
            if isinstance(mgr, dict) and self._is_callable_val(mgr.get('on_enter')):
                return mgr['on_enter']
            if isinstance(mgr, SdevInstance):
                return self._resolve_active_method(mgr.sdev_class, mgr, 'on_enter')
            return None
        def _get_exit(mgr: Any):
            if isinstance(mgr, dict) and self._is_callable_val(mgr.get('on_exit')):
                return mgr['on_exit']
            if isinstance(mgr, SdevInstance):
                return self._resolve_active_method(mgr.sdev_class, mgr, 'on_exit')
            return None

        try:
            for expr, alias in node.items:
                mgr = self._execute(expr, scope)
                enter = _get_enter(mgr)
                bound = self._call_function(enter, [], node.line) if enter else mgr
                opened.append(mgr)
                if alias:
                    scope.define(alias, bound)
            res = self._execute(node.body, scope)
            for mgr in reversed(opened):
                ex = _get_exit(mgr)
                if ex:
                    self._call_function(ex, [None], node.line)
            opened.clear()
            return res
        except (ReturnException, BreakException, ContinueException):
            for mgr in reversed(opened):
                ex = _get_exit(mgr)
                if ex:
                    self._call_function(ex, [None], node.line)
            opened.clear()
            raise
        except Exception as exc:
            for mgr in reversed(opened):
                ex = _get_exit(mgr)
                if ex:
                    suppressed = self._call_function(ex, [str(exc)], node.line)
                    if self._is_truthy(suppressed):
                        opened.clear()
                        return None
            opened.clear()
            raise

    def _resolve_active_method(self, sdev_class: SdevClass, instance: SdevInstance, name: str) -> Any:
        chain: List[Any] = []
        if name == 'init':
            # A class without its own init uses its nearest parent's (parity with the TS runtime).
            owner: Optional[SdevClass] = sdev_class
            while owner is not None and owner.constructor is None:
                owner = owner.parent
            base = owner.constructor if owner is not None else None
        else:
            base = self._find_method(sdev_class, name)
        if base is not None:
            chain.append(base)

        mro: List[SdevClass] = []
        cur: Optional[SdevClass] = sdev_class
        while cur is not None:
            mro.append(cur)
            cur = cur.parent
        mro.reverse()

        for c in mro:
            for layer in c.feature_layers:
                fname = layer.get('feature_name')
                if fname is None or self._fop_is_enabled(fname):
                    m = layer.get('methods', {}).get(name)
                    if m is not None:
                        chain.append(m)

        if not chain:
            return None
        if len(chain) == 1 and isinstance(chain[0], SdevMethod):
            return SdevBoundMethod(instance, chain[0])

        def _build_chain(idx: int) -> SdevBuiltin:
            curr = chain[idx]
            def _invoke_curr(call_args: List[Any], call_line: int):
                if isinstance(curr, SdevMethod):
                    return self._call_bound_method(SdevBoundMethod(instance, curr), call_args, call_line)
                needs_self = not isinstance(curr, (SdevUserFunc, SdevLambda)) or (len(curr.params) > len(call_args)) or (bool(curr.params) and curr.params[0] == 'self')
                pass_args = call_args if (call_args and call_args[0] is instance) or not needs_self else [instance] + list(call_args)
                return self._call_function(curr, pass_args, call_line)

            if idx == 0:
                return SdevBuiltin(name, _invoke_curr)

            prev_bound = _build_chain(idx - 1)
            def _wrapped(call_args: List[Any], call_line: int):
                def _prev_for_proceed(p_args: List[Any], p_line: int):
                    norm = p_args[1:] if (p_args and p_args[0] is instance) else p_args
                    return prev_bound.func(norm, p_line)
                prev_proceed = SdevBuiltin('proceed', _prev_for_proceed)
                return self._fop_with_proceed(prev_proceed, lambda: _invoke_curr(call_args, call_line))
            return SdevBuiltin(name, _wrapped)

        return _build_chain(len(chain) - 1)
    
    def _execute_block(self, node: BlockStatement, env: Environment) -> Any:
        block_env = Environment(env)
        result = None
        for stmt in node.statements:
            result = self._execute(stmt, block_env)
        return result
    
    def _is_truthy(self, value: Any) -> bool:
        if value is None:
            return False
        if isinstance(value, bool):
            return value
        if isinstance(value, (int, float)):
            return value != 0
        if isinstance(value, str):
            return len(value) > 0
        if isinstance(value, list):
            return len(value) > 0
        return True
    
    def _is_equal(self, a: Any, b: Any) -> bool:
        if a is None and b is None:
            return True
        if a is None or b is None:
            return False
        if isinstance(a, list) and isinstance(b, list):
            if len(a) != len(b):
                return False
            return all(self._is_equal(x, y) for x, y in zip(a, b))
        return a == b
    
    def _find_method(self, sdev_class: SdevClass, name: str) -> Optional[SdevMethod]:
        """Find a method in class hierarchy"""
        if name in sdev_class.methods:
            return sdev_class.methods[name]
        if sdev_class.parent:
            return self._find_method(sdev_class.parent, name)
        return None
    
    def _stringify(self, value: Any) -> str:
        if value is None:
            return 'void'
        if isinstance(value, bool):
            return 'yep' if value else 'nope'
        if isinstance(value, float):
            if math.isnan(value):
                return 'NaN'
            if math.isinf(value):
                return 'inf' if value > 0 else '-inf'
            if value == int(value):
                return str(int(value))
            return str(value)
        if isinstance(value, int):
            return str(value)
        if isinstance(value, (SdevBuiltin, SdevUserFunc, SdevLambda, SdevBoundMethod)):
            return '<conjuration>'
        if isinstance(value, SdevClass):
            return f'<essence {value.name}>'
        if isinstance(value, SdevInstance):
            return f'<{value.sdev_class.name} instance>'
        if isinstance(value, SdevVector2):
            return f'Vec2({value.x}, {value.y})'
        if isinstance(value, SdevSprite):
            return f'Sprite(x={value.x}, y={value.y})'
        if isinstance(value, _SdevAgNode):
            return f'Var({tensor_format(value.val)})'
        if isinstance(value, _SdevTensor):
            return tensor_format(value)
        if isinstance(value, (SdevSet, SdevMap, SdevQueue, SdevStack, SdevLinkedList)):
            return repr(value)
        if isinstance(value, list):
            return '[' + ', '.join(self._stringify(v) for v in value) + ']'
        if isinstance(value, dict):
            entries = ', '.join(f'{k}: {self._stringify(v)}' for k, v in value.items())
            return ':: ' + entries + ' ;;'
        return str(value)

# ============= Public API =============

# ============= sdev:ai (`!#ai`) files =============
# The translator is the sdev-written one (lang/agent/ai-dialect.sdev), run by
# this interpreter — the same code the browser and CLI run in sdev-engine.ts.

# >>> AI_DIALECT_SDEV — generated by scripts/embed-ai-dialect.mjs, do not edit
_AI_DIALECT_SDEV = "// =====================================================================\n// blocks.sdev — the code understander's block-closing rules, in sdev.\n//\n// People rarely write `end`, and AI models sometimes forget a `}`.\n// These rules close what was left open, using indentation as the guide:\n//   * an indented body closes as soon as the code steps back out of it\n//   * a blank line followed by a shallower line closes it too\n//   * anything still open is closed at the end of the file\n// Flat files that write their own `end` / `}` are left untouched.\n// =====================================================================\n\nforge BLOCK_OPENS be \"^\\\\s*(?:to\\\\s+[\\\\p{L}\\\\p{N}_]|if\\\\b|while\\\\b|for\\\\s+each\\\\b|kind\\\\b|attempt\\\\b|match\\\\b)\"\nforge BLOCK_CLOSES be \"^\\\\s*end\\\\b\"\nforge BLOCK_CONTINUES be \"^\\\\s*(?:else|end)\\\\b\"\n\nconjure next_code_line(ls, start) ::\n  forge j be start\n  cycle j < measure(ls) ::\n    ponder trim(ls[j]) differs \"\" ::\n      yield ls[j]\n    ;;\n    j be j + 1\n  ;;\n  yield void\n;;\n\n// English canonical form: if / while / for each / to … closed by `end`\nconjure close_blocks(source) ::\n  forge ls be lines(source)\n  forge out be []\n  // each open block is [indent, has_body]\n  forge stack be []\n  forge i be 0\n  cycle i < measure(ls) ::\n    forge line be ls[i]\n    ponder trim(line) equals \"\" ::\n      forge nxt be next_code_line(ls, i + 1)\n      ponder nxt differs void also isnt regex_test(nxt, BLOCK_CONTINUES) ::\n        cycle measure(stack) > 0 also measure(leading_space(nxt)) <= measure(stack[-1][0]) ::\n          out be out + [stack[-1][0] + \"end\"]\n          stack be portion(stack, 0, measure(stack) - 1)\n        ;;\n      ;;\n      out be out + [line]\n    ;; otherwise ::\n      forge w be measure(leading_space(line))\n      forge cont be regex_test(line, BLOCK_CONTINUES)\n      cycle measure(stack) > 0 also stack[-1][1] also w <= measure(stack[-1][0]) also isnt (cont also w equals measure(stack[-1][0])) ::\n        out be out + [stack[-1][0] + \"end\"]\n        stack be portion(stack, 0, measure(stack) - 1)\n      ;;\n      ponder measure(stack) > 0 also w > measure(stack[-1][0]) ::\n        stack[measure(stack) - 1] be [stack[-1][0], yep]\n      ;;\n      ponder regex_test(line, BLOCK_CLOSES) ::\n        ponder measure(stack) > 0 ::\n          stack be portion(stack, 0, measure(stack) - 1)\n        ;;\n      ;; otherwise ponder regex_test(line, \"^\\\\s*else\\\\b\") also measure(stack) > 0 ::\n        stack[measure(stack) - 1] be [stack[-1][0], nope]\n      ;; otherwise ponder regex_test(line, BLOCK_OPENS) ::\n        stack be stack + [[leading_space(line), nope]]\n      ;;\n      out be out + [line]\n    ;;\n    i be i + 1\n  ;;\n  cycle measure(stack) > 0 ::\n    out be out + [stack[-1][0] + \"end\"]\n    stack be portion(stack, 0, measure(stack) - 1)\n  ;;\n  yield unlines(out)\n;;\n\n// code of a line with strings and // comments removed, for brace counting\nconjure brace_code(line) ::\n  forge c be regex_replace(line, \"\\\"[^\\\"\\\\\\\\]*(?:\\\\\\\\.[^\\\"\\\\\\\\]*)*\\\"|'[^']*'\", \"\\\"\\\"\")\n  forge k be find_from(c, \"//\", 0)\n  ponder k >= 0 ::\n    c be snatch(c, 0, k)\n  ;;\n  yield trim(c)\n;;\n\n// sdev:ai form: blocks are { … }; add any `}` a model forgot\nconjure close_ai_braces(source) ::\n  forge ls be lines(source)\n  forge out be []\n  forge stack be []\n  iterate line through ls ::\n    forge code be brace_code(line)\n    ponder code equals \"\" ::\n      out be out + [line]\n    ;; otherwise ::\n      forge w be measure(leading_space(line))\n      forge closing be startswith(code, \"}\")\n      // stepping back to (or out of) an opener's level without `}` closes it\n      cycle measure(stack) > 0 also (w < measure(stack[-1]) either (w equals measure(stack[-1]) also isnt closing)) ::\n        out be out + [stack[-1] + \"}\"]\n        stack be portion(stack, 0, measure(stack) - 1)\n      ;;\n      ponder closing also measure(stack) > 0 ::\n        stack be portion(stack, 0, measure(stack) - 1)\n      ;;\n      ponder endswith(code, \"{\") ::\n        stack be stack + [leading_space(line)]\n      ;;\n      out be out + [line]\n    ;;\n  ;;\n  cycle measure(stack) > 0 ::\n    out be out + [stack[-1] + \"}\"]\n    stack be portion(stack, 0, measure(stack) - 1)\n  ;;\n  yield unlines(out)\n;;\n\n// structure report: [[line, message], …] for blocks that never close or close twice\nconjure check_blocks(source) ::\n  forge problems be []\n  forge stack be []\n  forge n be 0\n  iterate line through lines(source) ::\n    n be n + 1\n    forge code be brace_code(line)\n    ponder endswith(code, \"::\") either endswith(code, \"{\") ::\n      ponder startswith(code, \";;\") either startswith(code, \"}\") ::\n        ponder measure(stack) equals 0 ::\n          problems be problems + [[n, \"nothing is open here to continue\"]]\n        ;; otherwise ::\n          stack[measure(stack) - 1] be n\n        ;;\n      ;; otherwise ::\n        stack be stack + [n]\n      ;;\n    ;; otherwise ponder startswith(code, \";;\") either startswith(code, \"}\") ::\n      ponder measure(stack) equals 0 ::\n        problems be problems + [[n, \"this closes a block that was never opened\"]]\n      ;; otherwise ::\n        stack be portion(stack, 0, measure(stack) - 1)\n      ;;\n    ;;\n  ;;\n  iterate s through stack ::\n    problems be problems + [[s, \"this block is never closed\"]]\n  ;;\n  yield problems\n;;\n\n// =====================================================================\n// ai-dialect.sdev — \"sdev:ai\", the dialect written for AI models.\n//\n// Designed for how language models generate code:\n//   * every statement says what it is in its first token (v, f, r, p, ?, w, each)\n//   * blocks are always { … } — no indentation rules, no guessed closings\n//   * short, common tokens: fewer tokens -> faster, cheaper generation\n//   * the familiar operators models already know: == != && || !\n//\n// A file starts with  !#ai  and is translated to canonical sdev before it\n// runs. sdev_to_ai turns canonical sdev back into the AI form, so a model\n// can be given any program to read in the dense form.\n//\n//   v x = 5               forge x be 5\n//   x = x + 1             x be x + 1\n//   x += 2                x be x + (2)\n//   p(x)                  speak(x)\n//   f add(a, b) {         conjure add(a, b) ::\n//   r a + b               yield a + b\n//   ? x > 3 {             ponder x > 3 ::\n//   } :? x > 1 {          ;; otherwise ponder x > 1 ::\n//   } : {                 ;; otherwise ::\n//   w i < 3 {             cycle i < 3 ::\n//   each n in xs {        iterate n through xs ::\n//   try { … } catch e {   attempt :: … ;; rescue e ::\n//   brk / next            yeet / skip\n//   k N = 3               fixed N be 3\n//   c Dog : Animal {      essence Dog extend Animal ::\n//   s Uart {              shape Uart ::      (a memory layout; field lines\n//     dr u32                dr u32            such as `fr u32 at 0x18` or\n//   }                     ;;                 `buf [16] u8` stay as written)\n//   throw e               hurl e\n//   } finally {           ;; ensure ::\n//   }                     ;;\n//   == != && || !         equals differs also either isnt\n//\n// Records, choices, match, tasks, tests and the rest of the extended syntax keep their\n// words and get the same braces:\n//   record P {  x: number = 0      record P ::  x: number be 0\n//   f g(a: number) returns text {  conjure g(a: number) returns text ::\n//   r match s {  Dot -> p(1)       yield match s ::  Dot -> speak(1)\n//   } catch TooBig size {          ;; rescue TooBig size ::\n// =====================================================================\n\n// split a line into [code, text, code, text, …] so strings are never touched\nconjure ai_segments(line) ::\n  yield regex_find_all(line, \"\\\"[^\\\"\\\\\\\\]*(?:\\\\\\\\.[^\\\"\\\\\\\\]*)*\\\"|'[^']*'|[^\\\"']+|[\\\"']\")\n;;\n\nconjure ai_ops_to_sdev(code) ::\n  forge c be code\n  c be regex_replace(c, \"\\\\s*==\\\\s*\", \" equals \")\n  c be regex_replace(c, \"\\\\s*!=\\\\s*\", \" differs \")\n  c be regex_replace(c, \"\\\\s*&&\\\\s*\", \" also \")\n  c be regex_replace(c, \"\\\\s*\\\\|\\\\|\\\\s*\", \" either \")\n  c be regex_replace(c, \"(^|[^\\\\p{L}\\\\p{N}_])!\\\\s*(?!=)\", \"$1isnt \")\n  c be regex_replace(c, \"\\\\btrue\\\\b\", \"yep\")\n  c be regex_replace(c, \"\\\\bfalse\\\\b\", \"nope\")\n  c be regex_replace(c, \"\\\\bnull\\\\b\", \"void\")\n  yield c\n;;\n\nconjure ai_ops_to_ai(code) ::\n  forge c be code\n  c be regex_replace(c, \"\\\\s+equals\\\\s+\", \" == \")\n  c be regex_replace(c, \"\\\\s+differs\\\\s+\", \" != \")\n  c be regex_replace(c, \"\\\\s+also\\\\s+\", \" && \")\n  c be regex_replace(c, \"\\\\s+either\\\\s+\", \" || \")\n  c be regex_replace(c, \"\\\\bisnt\\\\s+\", \"!\")\n  c be regex_replace(c, \"\\\\byep\\\\b\", \"true\")\n  c be regex_replace(c, \"\\\\bnope\\\\b\", \"false\")\n  c be regex_replace(c, \"\\\\bvoid\\\\b\", \"null\")\n  yield c\n;;\n\nconjure ai_map_code(line, to_sdev) ::\n  forge out be \"\"\n  iterate seg through ai_segments(line) ::\n    ponder startswith(seg, \"\\\"\") either startswith(seg, \"'\") ::\n      out be out + seg\n    ;; otherwise ponder to_sdev ::\n      out be out + ai_ops_to_sdev(seg)\n    ;; otherwise ::\n      out be out + ai_ops_to_ai(seg)\n    ;;\n  ;;\n  yield out\n;;\n\nforge AI_NAME be \"[\\\\p{L}_][\\\\p{L}\\\\p{N}_]*\"\n\n// a line that opens a block with one of the extended words: its `{` becomes `::`\nforge AI_WORDS be \"(?:once\\\\s+record|record|choice|trait|implement|service|layer|model|test|together|provide|action|maybe\\\\s+action|match|wait\\\\s+for\\\\s+first|race|all|within|start)\"\n\nconjure ai_open(line) ::\n  forge m be regex_capture(line, \"^((?:(?:.*\\\\s)?(?:be|yield)\\\\s+)?\" + AI_WORDS + \"(?:\\\\s+[^\\\\s(=.].*?)?)\\\\s*\\\\{$\")\n  ponder m differs void ::\n    yield m[1] + \" ::\"\n  ;;\n  // on one line: record TooBig { size: number }\n  m be regex_capture(line, \"^((?:record|choice)\\\\s+[^a-z][^{]*?)\\\\s*\\\\{\\\\s*(.+?)\\\\s*\\\\}$\")\n  ponder m differs void ::\n    yield m[1] + \" :: \" + m[2] + \" ;;\"\n  ;;\n  yield line\n;;\n\n// the lines only extended programs have; \"\" for any other\nconjure ai_extended_line(body) ::\n  forge m be regex_capture(body, \"^\\\\}\\\\s*catch\\\\s+(.+?)\\\\s*\\\\{$\")\n  ponder m differs void ::\n    yield \";; rescue \" + ai_map_code(m[1], yep) + \" ::\"\n  ;;\n  m be regex_capture(body, \"^(default\\\\s+)?f\\\\s+(\" + AI_NAME + \"(?:\\\\s+of\\\\s+[^(]+)?\\\\s*\\\\(.*\\\\).*?)\\\\s*(\\\\{)?$\")\n  ponder m differs void ::\n    yield m[1] + \"conjure \" + ai_map_code(m[2], yep) + (m[3] equals \"\" ~ \"\" : \" ::\")\n  ;;\n  m be regex_capture(body, \"^v\\\\s+(\" + AI_NAME + \"\\\\s*:[^=]+?|\" + AI_NAME + \"\\\\s+[^=]+?)\\\\s*=\\\\s*(.+)$\")\n  ponder m differs void ::\n    yield ai_open(\"forge \" + m[1] + \" be \" + ai_map_code(m[2], yep))\n  ;;\n  m be regex_capture(body, \"^(defer|errdefer)\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield m[1] + \" \" + ai_line_to_sdev(m[2])\n  ;;\n  // the arms of a match\n  m be regex_capture(body, \"^(:|[^=]*?)\\\\s*->\\\\s*(\\\\{|p\\\\(.*|brk|next|r|r\\\\s.*|throw\\\\s.*)$\")\n  ponder m differs void also isnt regex_test(body, \"^[vkr]\\\\s\") ::\n    yield (m[1] equals \":\" ~ \"otherwise\" : ai_map_code(m[1], yep)) + \" -> \" + (m[2] equals \"{\" ~ \"::\" : ai_line_to_sdev(m[2]))\n  ;;\n  m be regex_capture(body, \"^:\\\\s*->\\\\s*(.+)$\")\n  ponder m differs void ::\n    yield \"otherwise -> \" + ai_map_code(m[1], yep)\n  ;;\n  forge open be ai_open(body)\n  ponder open differs body ::\n    yield ai_map_code(open, yep)\n  ;;\n  yield \"\"\n;;\n\n// one AI line -> one canonical line (or void when it is not AI syntax)\nconjure ai_line_to_sdev(body) ::\n  forge m be regex_capture(body, \"^\\\\}\\\\s*:\\\\?\\\\s*(.+?)\\\\s*\\\\{$\")\n  ponder m differs void ::\n    yield \";; otherwise ponder \" + ai_map_code(m[1], yep) + \" ::\"\n  ;;\n  ponder regex_test(body, \"^\\\\}\\\\s*:\\\\s*\\\\{$\") ::\n    yield \";; otherwise ::\"\n  ;;\n  m be regex_capture(body, \"^\\\\}\\\\s*catch\\\\s+(\" + AI_NAME + \")\\\\s*\\\\{$\")\n  ponder m differs void ::\n    yield \";; rescue \" + m[1] + \" ::\"\n  ;;\n  ponder body equals \"}\" ::\n    yield \";;\"\n  ;;\n  ponder regex_test(body, \"^try\\\\s*\\\\{$\") ::\n    yield \"attempt ::\"\n  ;;\n  ponder regex_test(body, \"^\\\\}\\\\s*finally\\\\s*\\\\{$\") ::\n    yield \";; ensure ::\"\n  ;;\n  m be regex_capture(body, \"^k\\\\s+(\" + AI_NAME + \")\\\\s*=\\\\s*(.+)$\")\n  ponder m differs void ::\n    yield \"fixed \" + m[1] + \" be \" + ai_map_code(m[2], yep)\n  ;;\n  m be regex_capture(body, \"^c\\\\s+(\" + AI_NAME + \")(?:\\\\s*:\\\\s*(\" + AI_NAME + \"))?\\\\s*\\\\{$\")\n  ponder m differs void ::\n    ponder m[2] equals \"\" ::\n      yield \"essence \" + m[1] + \" ::\"\n    ;;\n    yield \"essence \" + m[1] + \" extend \" + m[2] + \" ::\"\n  ;;\n  m be regex_capture(body, \"^s\\\\s+(\" + AI_NAME + \")\\\\s*\\\\{$\")\n  ponder m differs void ::\n    yield \"shape \" + m[1] + \" ::\"\n  ;;\n  m be regex_capture(body, \"^throw\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield \"hurl \" + ai_map_code(m[1], yep)\n  ;;\n  m be regex_capture(body, \"^v\\\\s+(\" + AI_NAME + \")\\\\s*=\\\\s*(.+)$\")\n  ponder m differs void ::\n    yield ai_open(\"forge \" + m[1] + \" be \" + ai_map_code(m[2], yep))\n  ;;\n  m be regex_capture(body, \"^f\\\\s+(\" + AI_NAME + \")\\\\s*\\\\(([^)]*)\\\\)\\\\s*\\\\{$\")\n  ponder m differs void ::\n    yield \"conjure \" + m[1] + \"(\" + m[2] + \") ::\"\n  ;;\n  m be regex_capture(body, \"^r(\\\\s+(.+))?$\")\n  ponder m differs void ::\n    ponder m[2] equals \"\" ::\n      yield \"yield void\"\n    ;;\n    yield ai_open(\"yield \" + ai_map_code(m[2], yep))\n  ;;\n  m be regex_capture(body, \"^p\\\\((.*)\\\\)$\")\n  ponder m differs void ::\n    yield \"speak(\" + ai_map_code(m[1], yep) + \")\"\n  ;;\n  m be regex_capture(body, \"^\\\\?\\\\s*(.+?)\\\\s*\\\\{$\")\n  ponder m differs void ::\n    yield \"ponder \" + ai_map_code(m[1], yep) + \" ::\"\n  ;;\n  m be regex_capture(body, \"^w\\\\s+(.+?)\\\\s*\\\\{$\")\n  ponder m differs void ::\n    yield \"cycle \" + ai_map_code(m[1], yep) + \" ::\"\n  ;;\n  m be regex_capture(body, \"^each\\\\s+(\" + AI_NAME + \")\\\\s+in\\\\s+(.+?)\\\\s*\\\\{$\")\n  ponder m differs void ::\n    yield \"iterate \" + m[1] + \" through \" + ai_map_code(m[2], yep) + \" ::\"\n  ;;\n  ponder body equals \"brk\" ::\n    yield \"yeet\"\n  ;;\n  ponder body equals \"next\" ::\n    yield \"skip\"\n  ;;\n  // compound assignment: x += e / x -= e / x *= e / x /= e\n  m be regex_capture(body, \"^(\" + AI_NAME + \"(?:\\\\[[^\\\\]]+\\\\])*(?:\\\\.\" + AI_NAME + \"(?:\\\\[[^\\\\]]+\\\\])*)*)\\\\s*([-+*/])=\\\\s*(.+)$\")\n  ponder m differs void ::\n    yield m[1] + \" be \" + m[1] + \" \" + m[2] + \" (\" + ai_map_code(m[3], yep) + \")\"\n  ;;\n  // index or name assignment: x = e / xs[0] = e / o.k = e\n  m be regex_capture(body, \"^(\" + AI_NAME + \"(?:\\\\[[^\\\\]]+\\\\])*(?:\\\\.\" + AI_NAME + \"(?:\\\\[[^\\\\]]+\\\\])*)*)\\\\s*=\\\\s*([^=].*)$\")\n  ponder m differs void ::\n    yield ai_open(m[1] + \" be \" + ai_map_code(m[2], yep))\n  ;;\n  forge extended be ai_extended_line(body)\n  ponder extended differs \"\" ::\n    yield extended\n  ;;\n  // a bare call or expression\n  yield ai_map_code(body, yep)\n;;\n\nconjure ai_to_sdev(source) ::\n  forge out be []\n  iterate line through lines(close_ai_braces(source)) ::\n    forge indent be leading_space(line)\n    forge body be trim(line)\n    ponder body equals \"\" either startswith(body, \"//\") either startswith(body, \"!#ai\") ::\n      ponder isnt startswith(body, \"!#ai\") ::\n        out be out + [line]\n      ;;\n    ;; otherwise ::\n      out be out + [indent + ai_line_to_sdev(body)]\n    ;;\n  ;;\n  yield unlines(out)\n;;\n\n// canonical sdev -> the AI form\n// the English canonical forms (say / set / if / while / for each / to … with / end)\nconjure english_line_to_ai(body, AI_DECLARED) ::\n  forge m be regex_capture(body, \"^say\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield \"p(\" + ai_map_code(m[1], nope) + \")\"\n  ;;\n  m be regex_capture(body, \"^set\\\\s+(\" + AI_NAME + \"(?:\\\\[[^\\\\]]+\\\\])*(?:\\\\.\" + AI_NAME + \"(?:\\\\[[^\\\\]]+\\\\])*)*)\\\\s+to\\\\s+(.+)$\")\n  ponder m differs void ::\n    ponder has(AI_DECLARED, m[1]) either contains(m[1], \"[\") either contains(m[1], \".\") ::\n      yield m[1] + \" = \" + ai_map_code(m[2], nope)\n    ;;\n    AI_DECLARED[m[1]] be yep\n    yield \"v \" + m[1] + \" = \" + ai_map_code(m[2], nope)\n  ;;\n  m be regex_capture(body, \"^if\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield \"? \" + ai_cond(m[1]) + \" {\"\n  ;;\n  m be regex_capture(body, \"^else\\\\s+if\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield \"} :? \" + ai_cond(m[1]) + \" {\"\n  ;;\n  ponder body equals \"else\" ::\n    yield \"} : {\"\n  ;;\n  ponder body equals \"end\" ::\n    yield \"}\"\n  ;;\n  m be regex_capture(body, \"^shape\\\\s+(\" + AI_NAME + \")$\")\n  ponder m differs void ::\n    yield \"s \" + m[1] + \" {\"\n  ;;\n  m be regex_capture(body, \"^while\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield \"w \" + ai_cond(m[1]) + \" {\"\n  ;;\n  m be regex_capture(body, \"^for\\\\s+(each\\\\s+)?(\" + AI_NAME + \")\\\\s+in\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield \"each \" + m[2] + \" in \" + ai_map_code(m[3], nope) + \" {\"\n  ;;\n  m be regex_capture(body, \"^to\\\\s+(\" + AI_NAME + \")(\\\\s+with\\\\s+(.+))?$\")\n  ponder m differs void ::\n    forge params be m[3] equals \"\" ~ \"\" : weave(words(m[3]), \", \")\n    yield \"f \" + m[1] + \"(\" + params + \") {\"\n  ;;\n  m be regex_capture(body, \"^return(\\\\s+(.+))?$\")\n  ponder m differs void ::\n    yield \"r \" + ai_map_code(m[2], nope)\n  ;;\n  ponder body equals \"break\" ::\n    yield \"brk\"\n  ;;\n  ponder body equals \"continue\" ::\n    yield \"next\"\n  ;;\n  yield \"\"\n;;\n\n// English comparisons -> symbols\nconjure ai_cond(c) ::\n  forge out be \"\"\n  iterate seg through ai_segments(c) ::\n    ponder startswith(seg, \"\\\"\") either startswith(seg, \"'\") ::\n      out be out + seg\n    ;; otherwise ::\n      forge x be seg\n      x be regex_replace(x, \"\\\\s+is\\\\s+not\\\\s+\", \" != \")\n      x be regex_replace(x, \"\\\\s+is\\\\s+(\\\\S+)\\\\s+or\\\\s+more\\\\b\", \" >= $1\")\n      x be regex_replace(x, \"\\\\s+is\\\\s+(\\\\S+)\\\\s+or\\\\s+less\\\\b\", \" <= $1\")\n      x be regex_replace(x, \"\\\\s+is\\\\s+\", \" == \")\n      x be regex_replace(x, \"\\\\s+and\\\\s+\", \" && \")\n      x be regex_replace(x, \"\\\\s+or\\\\s+\", \" || \")\n      x be regex_replace(x, \"(^|\\\\s)not\\\\s+\", \"$1!\")\n      out be out + ai_ops_to_ai(x)\n    ;;\n  ;;\n  yield out\n;;\n\n// the lines only extended programs have; \"\" for any other\nconjure extended_line_to_ai(body) ::\n  forge m be regex_capture(body, \"^;;\\\\s*rescue\\\\s+(.+?)\\\\s*::$\")\n  ponder m differs void ::\n    yield \"} catch \" + m[1] + \" {\"\n  ;;\n  m be regex_capture(body, \"^(default\\\\s+)?conjure\\\\s+(.+?)\\\\s*(::)?$\")\n  ponder m differs void ::\n    yield m[1] + \"f \" + ai_map_code(m[2], nope) + (m[3] equals \"\" ~ \"\" : \" {\")\n  ;;\n  m be regex_capture(body, \"^forge\\\\s+(\" + AI_NAME + \"\\\\s*:.+?|\" + AI_NAME + \"\\\\s+.+?)\\\\s+be\\\\s+(.+?)\\\\s*(::)?$\")\n  ponder m differs void ::\n    yield \"v \" + m[1] + \" = \" + ai_map_code(m[2], nope) + (m[3] equals \"\" ~ \"\" : \" {\")\n  ;;\n  m be regex_capture(body, \"^((?:record|choice)\\\\s+[^:]*?)\\\\s*::\\\\s+(.+?)\\\\s*;;$\")\n  ponder m differs void ::\n    yield m[1] + \" { \" + m[2] + \" }\"\n  ;;\n  m be regex_capture(body, \"^(defer|errdefer)\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield m[1] + \" \" + sdev_line_to_ai(m[2], {})\n  ;;\n  m be regex_capture(body, \"^otherwise\\\\s*->\\\\s*(.+)$\")\n  ponder m differs void also m[1] differs \"::\" ::\n    yield \": -> \" + sdev_line_to_ai(m[1], {})\n  ;;\n  m be regex_capture(body, \"^(.*(?:\\\\sbe|yield)\\\\s+)?(\" + AI_WORDS + \"(?:\\\\s+.*?)?)\\\\s*::$\")\n  ponder m differs void ::\n    forge head be regex_replace(regex_replace(m[1], \"^yield\\\\s+$\", \"r \"), \"\\\\s+be\\\\s+$\", \" = \")\n    head be regex_replace(head, \"^forge\\\\s+\", \"v \")\n    yield head + trim(ai_map_code(m[2], nope)) + \" {\"\n  ;;\n  m be regex_capture(body, \"^([^\\\"']*?)\\\\s*->\\\\s*(::|speak\\\\(.*|yeet|skip|yield\\\\s.*|hurl\\\\s.*)$\")\n  ponder m differs void ::\n    yield ai_map_code(regex_replace(m[1], \"^otherwise$\", \":\"), nope) + \" -> \" + (m[2] equals \"::\" ~ \"{\" : sdev_line_to_ai(m[2], {}))\n  ;;\n  yield \"\"\n;;\n\nconjure sdev_line_to_ai(body, declared) ::\n  forge english be english_line_to_ai(body, declared)\n  ponder english differs \"\" ::\n    yield english\n  ;;\n  forge m be regex_capture(body, \"^;;\\\\s*otherwise\\\\s+ponder\\\\s+(.+?)\\\\s*::$\")\n  ponder m differs void ::\n    yield \"} :? \" + ai_map_code(m[1], nope) + \" {\"\n  ;;\n  ponder regex_test(body, \"^;;\\\\s*otherwise\\\\s*::$\") ::\n    yield \"} : {\"\n  ;;\n  m be regex_capture(body, \"^;;\\\\s*rescue\\\\s+(\" + AI_NAME + \")\\\\s*::$\")\n  ponder m differs void ::\n    yield \"} catch \" + m[1] + \" {\"\n  ;;\n  ponder body equals \";;\" ::\n    yield \"}\"\n  ;;\n  ponder regex_test(body, \"^attempt\\\\s*::$\") ::\n    yield \"try {\"\n  ;;\n  ponder regex_test(body, \"^;;\\\\s*ensure\\\\s*::$\") ::\n    yield \"} finally {\"\n  ;;\n  m be regex_capture(body, \"^shape\\\\s+(\" + AI_NAME + \")\\\\s*::$\")\n  ponder m differs void ::\n    yield \"s \" + m[1] + \" {\"\n  ;;\n  // a one-line block: ponder c :: stmt ;;\n  m be regex_capture(body, \"^ponder\\\\s+(.+?)\\\\s*::\\\\s*(.+?)\\\\s*;;$\")\n  ponder m differs void ::\n    yield \"? \" + ai_map_code(m[1], nope) + \" {\\n  \" + sdev_line_to_ai(m[2], declared) + \"\\n}\"\n  ;;\n  m be regex_capture(body, \"^fixed\\\\s+(\" + AI_NAME + \")\\\\s+be\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield \"k \" + m[1] + \" = \" + ai_map_code(m[2], nope)\n  ;;\n  m be regex_capture(body, \"^essence\\\\s+(\" + AI_NAME + \")(?:\\\\s+extend\\\\s+(\" + AI_NAME + \"))?\\\\s*::$\")\n  ponder m differs void ::\n    ponder m[2] equals \"\" ::\n      yield \"c \" + m[1] + \" {\"\n    ;;\n    yield \"c \" + m[1] + \" : \" + m[2] + \" {\"\n  ;;\n  m be regex_capture(body, \"^hurl\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield \"throw \" + ai_map_code(m[1], nope)\n  ;;\n  m be regex_capture(body, \"^forge\\\\s+(\" + AI_NAME + \")\\\\s+be\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield \"v \" + m[1] + \" = \" + ai_map_code(m[2], nope)\n  ;;\n  m be regex_capture(body, \"^conjure\\\\s+(\" + AI_NAME + \")\\\\s*\\\\(([^)]*)\\\\)\\\\s*::$\")\n  ponder m differs void ::\n    yield \"f \" + m[1] + \"(\" + m[2] + \") {\"\n  ;;\n  forge extended be extended_line_to_ai(body)\n  ponder extended differs \"\" ::\n    yield extended\n  ;;\n  m be regex_capture(body, \"^yield\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield \"r \" + ai_map_code(m[1], nope)\n  ;;\n  m be regex_capture(body, \"^speak\\\\((.*)\\\\)$\")\n  ponder m differs void ::\n    yield \"p(\" + ai_map_code(m[1], nope) + \")\"\n  ;;\n  m be regex_capture(body, \"^ponder\\\\s+(.+?)\\\\s*::$\")\n  ponder m differs void ::\n    yield \"? \" + ai_map_code(m[1], nope) + \" {\"\n  ;;\n  m be regex_capture(body, \"^cycle\\\\s+(.+?)\\\\s*::$\")\n  ponder m differs void ::\n    yield \"w \" + ai_map_code(m[1], nope) + \" {\"\n  ;;\n  m be regex_capture(body, \"^iterate\\\\s+(\" + AI_NAME + \")\\\\s+through\\\\s+(.+?)\\\\s*::$\")\n  ponder m differs void ::\n    yield \"each \" + m[1] + \" in \" + ai_map_code(m[2], nope) + \" {\"\n  ;;\n  ponder body equals \"yeet\" ::\n    yield \"brk\"\n  ;;\n  ponder body equals \"skip\" ::\n    yield \"next\"\n  ;;\n  m be regex_capture(body, \"^(\" + AI_NAME + \"(?:\\\\[[^\\\\]]+\\\\])*(?:\\\\.\" + AI_NAME + \"(?:\\\\[[^\\\\]]+\\\\])*)*)\\\\s+be\\\\s+(.+)$\")\n  ponder m differs void ::\n    yield m[1] + \" = \" + ai_map_code(m[2], nope)\n  ;;\n  yield ai_map_code(body, nope)\n;;\n\nconjure sdev_to_ai(source) ::\n  forge out be [\"!#ai\"]\n  forge declared be ::\n  ;;\n  iterate line through lines(source) ::\n    forge indent be leading_space(line)\n    forge body be trim(line)\n    ponder body equals \"\" either startswith(body, \"//\") ::\n      out be out + [line]\n    ;; otherwise ::\n      // a line that became several (a one-line block) keeps its indentation\n      out be out + [indent + replace(sdev_line_to_ai(body, declared), \"\\n\", \"\\n\" + indent)]\n    ;;\n  ;;\n  yield unlines(out)\n;;\n"
# <<< AI_DIALECT_SDEV

_ai_translator = None

def is_ai_dialect(source: str) -> bool:
    """Does this file use sdev:ai (`!#ai` on its first code line)? Mirrors isAiDialect()."""
    for raw in source.split('\n')[:20]:
        t = raw.strip()
        if not t or t.startswith('//'):
            continue
        return re.match(r'^!#ai(?![A-Za-z0-9_])', t) is not None
    return False

def ai_to_sdev(source: str) -> str:
    """sdev:ai -> canonical sdev, by lang/agent/ai-dialect.sdev."""
    global _ai_translator
    if _ai_translator is None:
        program = Parser(Lexer(_AI_DIALECT_SDEV, source_language='English').tokenize()).parse()
        interp = Interpreter(lambda _s: None)
        interp.interpret(program)
        _ai_translator = (interp, interp.global_env.get('ai_to_sdev'))
    interp, fn = _ai_translator
    return str(interp._call_user_func(fn, [source], 0))

def execute(source: str, output_callback: Callable[[str], None] = print,
            source_language: str = 'auto') -> Any:
    """Execute sdev source code (auto-translated from any of 25 supported languages)."""
    if is_ai_dialect(source):
        source = ai_to_sdev(source)
    try:
        lexer = Lexer(source, source_language=source_language)
        tokens = lexer.tokenize()
        parser = Parser(tokens)
        program = parser.parse()
    except SdevError:
        if _needs_compiler(source):
            raise SdevError('this program uses records, choices, tasks, tests or v2 libraries, which this interpreter does not have \u2014 run it with the sdev command: sdev run', 1) from None
        raise
    interpreter = Interpreter(output_callback)
    return interpreter.interpret(program)

def _needs_compiler(source: str) -> bool:
    """v1 with the extended syntax is compiled (src/lang-bridge/extended/classic.mjs); here only the clear signs"""
    import re as _re
    if _re.search(r'(?m)^[ \t]*#!(?:sdev (?:v2|cortex)|dialect)\b', source):
        return False
    code = _re.sub(r'(?m)(?://|#).*$', '', ai_to_sdev(source) if is_ai_dialect(source) else source)
    return bool(_re.search(r'(?m)^[ \t]*(?:(?:once[ \t]+)?record|choice|trait|service|layer|model)[ \t]+[^\W\d_a-z]\w*[^\n]*::|^[ \t]*(?:test[ \t]+["\']|together\b)[^\n]*::|\bchannel[ \t]+of[ \t]|^[ \t]*(?:conjure|func|def)[ \t][^\n]*\)[ \t]*(?:returns|needs|fails)[ \t]', code)
                or _re.search(r'(?m)^[ \t]*use[ \t]+"lang/stdlib/', source))

def run_file(path: str) -> None:
    """Run a sdev file"""
    try:
        with open(path, 'r', encoding='utf-8') as f:
            source = f.read()
        execute(source)
    except FileNotFoundError:
        print(f"Error: File not found: {path}")
        sys.exit(1)
    except SdevError as e:
        print(f"Error: {e}")
        sys.exit(1)

def repl() -> None:
    """Start the sdev REPL"""
    print(f"sdev {__version__} - Interactive REPL")
    print("Type 'exit()' or Ctrl+C to quit\n")
    
    interpreter = Interpreter()
    
    while True:
        try:
            line = input("sdev> ")
            if not line.strip():
                continue
            
            # Multi-line input
            while line.count('::') > line.count(';;'):
                line += '\n' + input("...   ")
            
            lexer = Lexer(line)
            tokens = lexer.tokenize()
            parser = Parser(tokens)
            program = parser.parse()
            result = interpreter.interpret(program)
            
            if result is not None:
                print(interpreter._stringify(result))
                
        except KeyboardInterrupt:
            print("\nGoodbye!")
            break
        except EOFError:
            print("\nGoodbye!")
            break
        except SdevError as e:
            print(f"Error: {e}")
        except Exception as e:
            print(f"Internal error: {e}")

# ============= Main Entry Point =============

def _print_help():
    print("""sdev interpreter v{v}

Usage:
  sdev-interpreter.py [options] [file.sdev]

Options:
  --lang <Name>     Force source language (e.g. Spanish, Bulgarian). Default: auto.
  --translate-only  Print the translated English sdev source and exit.
  --languages       List the {n} supported source languages.
  --version         Print version and exit.
  -h, --help        Show this help.

If no file is given, an interactive REPL is started.
""".format(v=__version__, n=len(SUPPORTED_LANGUAGES)))

if __name__ == '__main__':
    # Windows consoles default to a legacy code page (cp1251 on Bulgarian systems), which
    # cannot print characters such as ✓ or emoji and crashed programs with UnicodeEncodeError.
    # newline='\n' keeps output identical to the TS runtime: Windows text mode would turn every
    # line break into \r\n.
    for _stream in (sys.stdout, sys.stderr):
        try:
            _stream.reconfigure(encoding='utf-8', errors='replace', newline='\n')
        except (AttributeError, ValueError):
            pass
    args = sys.argv[1:]
    lang = 'auto'
    translate_only = False
    file_arg = None
    i = 0
    while i < len(args):
        a = args[i]
        if a in ('-h', '--help'):
            _print_help(); sys.exit(0)
        elif a == '--version':
            print('sdev', __version__); sys.exit(0)
        elif a == '--languages':
            print('Supported source languages ({n}):'.format(n=len(SUPPORTED_LANGUAGES)))
            for L in SUPPORTED_LANGUAGES:
                print('  -', L)
            sys.exit(0)
        elif a == '--lang' and i + 1 < len(args):
            lang = args[i+1]; i += 2; continue
        elif a == '--translate-only':
            translate_only = True
        elif a.startswith('-'):
            print('Unknown option:', a); _print_help(); sys.exit(2)
        else:
            file_arg = a
        i += 1

    if translate_only:
        if not file_arg:
            print('--translate-only requires a file argument'); sys.exit(2)
        with open(file_arg, 'r', encoding='utf-8') as f:
            text = f.read()
        if is_ai_dialect(text):
            text = ai_to_sdev(text)
        out, detected = translate_source(text, lang)
        if detected:
            sys.stderr.write('[detected language: %s]\n' % detected)
        sys.stdout.write(out)
    elif file_arg:
        # run_file uses default execute(); honor --lang via custom path
        try:
            with open(file_arg, 'r', encoding='utf-8') as f:
                src_text = f.read()
            execute(src_text, source_language=lang)
        except FileNotFoundError:
            print('Error: File not found:', file_arg); sys.exit(1)
        except SdevError as e:
            print('Error:', e); sys.exit(1)
    else:
        repl()
