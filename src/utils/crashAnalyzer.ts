export type CrashCategory =
  | "outOfMemory"
  | "jvm32bit"
  | "javaTooOld"
  | "javaTooNew"
  | "javaVirtualMachine"
  | "graphicsDriver"
  | "openGLUnsupported"
  | "modMissing"
  | "modConflict"
  | "mixinFailed"
  | "optifineConflict"
  | "modLoaderBroken"
  | "fileCorrupt"
  | "fileChanged"
  | "entityCrash"
  | "blockCrash"
  | "configError"
  | "debugCrash"
  | "network"
  | "permission"
  | "generic";

interface CrashRule {
  category: CrashCategory;
  patterns: RegExp[];
}

/**
 * 规则参考 HMCL 的 CrashReportAnalyzer：
 * 先匹配 Java / 内存 / 显卡，再匹配加载器与 Mod，最后才落到通用原因。
 * 顺序很关键，避免 “Mixin 报错” 被更宽泛的 NoSuchMethod 规则抢先命中。
 */
const RULES: CrashRule[] = [
  {
    category: "outOfMemory",
    patterns: [
      /java\.lang\.outofmemoryerror/,
      /insufficient memory for the java runtime/,
      /the system is out of physical ram or swap space/,
      /out of memory error/,
      /error occurred during initialization of vm[\s\S]*too small maximum heap/,
      /failed to allocate memory/,
    ],
  },
  {
    category: "jvm32bit",
    patterns: [
      /could not reserve enough space for \d+kb object heap/,
      /specified size exceeds the maximum representable size/,
      /invalid maximum heap size/,
    ],
  },
  {
    category: "javaTooOld",
    patterns: [
      /unsupportedclassversionerror/,
      /has been compiled by a more recent version of the java runtime/,
      /only recognizes class file versions up to/,
    ],
  },
  {
    category: "javaTooNew",
    patterns: [
      /unable to make protected final java\.lang\.class java\.lang\.classloader\.defineclass/,
      /nosuchfieldexception: ucp/,
      /unsupported class file major version/,
      /module java\.base does not export/,
      /classnotfoundexception: jdk\.nashorn/,
      /classnotfoundexception: java\.lang\.invoke\.lambdametafactory/,
      /java\.lang\.classcastexception: (java\.base\/jdk|class jdk)/,
    ],
  },
  {
    category: "javaVirtualMachine",
    patterns: [
      /open ?j9|j9vminternals/,
      /java\.lang\.illegalargumentexception: the requested compatibility level java_11/,
    ],
  },
  {
    category: "graphicsDriver",
    patterns: [
      /pixel format not accelerated/,
      /couldn't set pixel format/,
      /exception_access_violation[\s\S]*# c\s+\[(ig|atio|nvoglv)/,
      /org\.lwjgl\.lwjglexception/,
      /glfw error/,
      /failed to create window/,
      /wgl.*failed/,
      /glx: failed to create context/,
      /failed to find service port for display/,
      /nswindow drag regions should only be invalidated/,
    ],
  },
  {
    category: "openGLUnsupported",
    patterns: [/the driver does not appear to support opengl/],
  },
  {
    category: "mixinFailed",
    patterns: [
      /mixinapplyerror/,
      /mixin prepare failed/,
      /mixin apply failed/,
      /injectionerror/,
      /critical injection failure/,
      /\.mixins\.json\] failed during/,
      /mixin apply for mod/,
    ],
  },
  {
    category: "optifineConflict",
    patterns: [
      /optifine[\s\S]{0,200}(nosuchmethoderror|incompatible|invalid services found)/,
      /(invalid services found optifine)/,
      /shaders mod detected/,
      /rtss.*not compatible with sodium/,
    ],
  },
  {
    category: "modMissing",
    patterns: [
      /could not find required mod/,
      /missing or unsupported mandatory dependencies/,
      /required mod .* is missing/,
      /mod .* requires .* which is missing/,
      /modresolutionexception/,
    ],
  },
  {
    category: "modConflict",
    patterns: [
      /found conflicting mods/,
      /incompatible mod set/,
      /incompatible mods found/,
      /warnings were found/,
      /found a duplicate mod/,
      /found duplicate mods/,
      /multipleargumentsforoptionexception/,
      /module .* reads another module named/,
    ],
  },
  {
    category: "modLoaderBroken",
    patterns: [
      /cannot find launch target fmlclient/,
      /invalid paths argument, contained no existing paths/,
      /failed to find minecraft resource version/,
      /could not find net\/minecraft\/client\/minecraft\.class/,
      /java\.lang\.nosuchmethoderror/,
      /java\.lang\.noclassdeffounderror/,
      /java\.lang\.illegalaccesserror/,
      /java\.lang\.classnotfoundexception: org\.spongepowered/,
    ],
  },
  {
    category: "fileChanged",
    patterns: [
      /sha1 digest error/,
      /signer information does not match/,
      /filealreadyexistsexception/,
      /extracted jar files found/,
      /directories below appear to be extracted jar files/,
    ],
  },
  {
    category: "fileCorrupt",
    patterns: [
      /could not find or load main class/,
      /invalid or corrupt jarfile/,
      /zip file is empty/,
      /error opening zip file/,
      /unable to access jarfile/,
      /invalid module name/,
    ],
  },
  {
    category: "entityCrash",
    patterns: [/entity type:[\s\S]{0,80}entity's exact location/, /ticking entity/],
  },
  {
    category: "blockCrash",
    patterns: [/block:[\s\S]{0,80}block location/, /tessellating block/],
  },
  {
    category: "configError",
    patterns: [
      /failed loading config file/,
      /com\.electronwill\.nightconfig\.core\.io\.parsingexception/,
      /not enough data available/,
    ],
  },
  {
    category: "debugCrash",
    patterns: [/manually triggered debug crash/],
  },
  {
    category: "network",
    patterns: [
      /unknownhostexception/,
      /connect timed out/,
      /connection refused/,
      /sslhandshakeexception/,
      /failed to download/,
      /could not connect to/,
    ],
  },
  {
    category: "permission",
    patterns: [/accessdeniedexception/, /permission denied/, /access is denied/, /拒绝访问/],
  },
  {
    category: "generic",
    patterns: [/the game crashed/, /exception in thread/, /游戏已退出/],
  },
];

const PACKAGE_BLACKLIST = new Set([
  "java",
  "javax",
  "sun",
  "jdk",
  "net",
  "minecraft",
  "mojang",
  "org",
  "com",
  "cn",
  "io",
  "cpw",
  "fabricmc",
  "spongepowered",
  "minecraftforge",
  "minecraft",
  "forge",
  "fml",
  "modlauncher",
  "launchwrapper",
  "asm",
  "objectweb",
  "lwjgl",
  "glfw",
  "apache",
  "google",
  "gson",
  "log4j",
  "slf4j",
]);

export interface CrashAnalysis {
  categories: CrashCategory[];
  /** 从堆栈里提取到的可疑 Mod/组件名，用于给用户更多线索 */
  keywords: string[];
}

/** 从崩溃文本中提取可疑组件（包名第二段） */
function extractKeywords(text: string): string[] {
  const keywords: string[] = [];
  const seen = new Set<string>();
  const linePattern = /at\s+([a-zA-Z_$][\w$]*(?:\.[\w$]+)+)/g;

  let match: RegExpExecArray | null;
  while ((match = linePattern.exec(text)) !== null) {
    const parts = match[1].split(".");
    for (let i = 0; i < parts.length - 1; i += 1) {
      const candidate = parts[i].toLowerCase();
      if (candidate.length < 3 || PACKAGE_BLACKLIST.has(candidate)) continue;
      if (seen.has(candidate)) break;
      seen.add(candidate);
      keywords.push(parts[i]);
      break;
    }
    if (keywords.length >= 6) break;
  }

  return keywords;
}

/**
 * 分析崩溃文本，返回按优先级排序的原因列表。
 * 匹配不到任何已知特征时返回 generic；空输入返回 null。
 */
export function analyzeCrash(text: string | null | undefined): CrashAnalysis | null {
  if (!text) return null;
  const normalized = text.toLowerCase();
  if (!normalized.trim()) return null;

  const categories: CrashCategory[] = [];
  for (const rule of RULES) {
    if (categories.includes(rule.category)) continue;
    if (rule.patterns.some((pattern) => pattern.test(normalized))) {
      categories.push(rule.category);
    }
  }

  // 命中具体原因后不再显示“通用失败”，避免信息重复
  const concrete = categories.filter((category) => category !== "generic");
  const finalCategories = (concrete.length > 0 ? concrete : categories).slice(0, 3);

  return {
    categories: finalCategories.length > 0 ? finalCategories : ["generic"],
    keywords: extractKeywords(text),
  };
}
