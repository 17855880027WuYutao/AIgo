"""Bounded stdin, stdout, imports and isolated text files for one run."""
import argparse
import builtins
import importlib
import io
import math
import posixpath
import random
import re
import sys
import time
from dataclasses import dataclass, field
from collections import namedtuple
from types import ModuleType

MAX_TEXT = 16000
MAX_FILES = 16
EXPORTS = {
    "math": ("acos", "asin", "atan", "atan2", "ceil", "comb", "copysign", "cos", "degrees", "dist",
             "e", "exp", "fabs", "factorial", "floor", "fmod", "fsum", "gcd", "hypot", "inf", "isclose",
             "isfinite", "isinf", "isnan", "isqrt", "lcm", "log", "log2", "log10", "nan", "perm", "pi",
             "pow", "prod", "radians", "sin", "sqrt", "tan", "tau", "trunc"),
    "collections": ("Counter", "OrderedDict", "defaultdict", "deque", "namedtuple"),
    "itertools": ("accumulate", "chain", "combinations", "combinations_with_replacement", "compress",
                  "count", "cycle", "dropwhile", "filterfalse", "groupby", "islice", "permutations", "product",
                  "repeat", "starmap", "takewhile", "tee", "zip_longest"),
    "functools": ("cache", "cmp_to_key", "lru_cache", "partial", "reduce", "total_ordering", "wraps"),
    "heapq": ("heapify", "heappop", "heappush", "heappushpop", "heapreplace", "merge", "nlargest", "nsmallest"),
    "bisect": ("bisect", "bisect_left", "bisect_right", "insort", "insort_left", "insort_right"),
    "statistics": ("mean", "fmean", "geometric_mean", "harmonic_mean", "median", "median_high", "median_low",
                   "mode", "multimode", "pstdev", "pvariance", "quantiles", "stdev", "variance"),
    "decimal": ("Decimal", "DecimalException", "InvalidOperation", "ROUND_HALF_UP", "ROUND_HALF_EVEN"),
    "fractions": ("Fraction",),
    "operator": ("add", "concat", "contains", "eq", "floordiv", "ge", "gt", "itemgetter", "le",
                 "lt", "mod", "mul", "ne", "neg", "pos", "pow", "sub", "truediv"),
    "re": ("compile", "escape", "findall", "finditer", "fullmatch", "match", "search", "split", "sub", "subn",
           "A", "I", "M", "S", "X", "ASCII", "IGNORECASE", "MULTILINE", "DOTALL", "VERBOSE", "error"),
    "json": ("dump", "dumps", "load", "loads", "JSONDecodeError"),
    "csv": ("reader", "writer", "DictReader", "DictWriter", "QUOTE_MINIMAL", "QUOTE_ALL", "QUOTE_NONNUMERIC",
            "QUOTE_NONE", "Error"),
    "string": ("ascii_letters", "ascii_lowercase", "ascii_uppercase", "digits", "hexdigits", "punctuation",
               "whitespace", "Template"),
    "datetime": ("date", "datetime", "time", "timedelta", "timezone"),
    "typing": ("Any", "Callable", "Dict", "Iterable", "Iterator", "List", "Mapping", "Optional", "Sequence",
               "Set", "Tuple", "Union"),
}
AVAILABLE_IMPORTS = frozenset(EXPORTS) | {
    "argparse", "os", "os.path", "pathlib", "random", "shutil", "sys", "time",
}
ANSI_CSI = re.compile(r"\x1b\[([0-?]*[ -/]*)?([@-~])")
TerminalSize = namedtuple("TerminalSize", ("columns", "lines"))


@dataclass
class RunInput:
    mode: str
    args: object
    stdin: str = ""
    files: dict = field(default_factory=dict)
    capture: bool = False
    argv: list = field(default_factory=list)
    bindings: dict = field(default_factory=dict)


class StandardInputRequired(EOFError):
    """The script attempted to read another line after the supplied input."""

    def __init__(self, prompt):
        super().__init__("标准输入已读完，请补充 stdin。")
        self.prompt = " ".join(ANSI_CSI.sub("", prompt).split())[:180]


class WorkspaceRestriction(PermissionError):
    """A requested path points outside the virtual file namespace."""


def workspace_path(path, allow_root=False):
    if not isinstance(path, str):
        raise TypeError("文件路径须为相对路径文本。")
    path = path.replace("\\", "/")
    members = path.split("/")
    if path.startswith("/") or ":" in path or ".." in members or "\x00" in path or len(path) > 220:
        raise WorkspaceRestriction("文件路径须位于本次运行的工作区内。")
    result = posixpath.normpath(path)
    if result == "." and not allow_root:
        raise IsADirectoryError(path)
    return result


def parse_run_input(value):
    if isinstance(value, list) or (isinstance(value, dict) and "$run" not in value):
        return RunInput("function", value)
    if not isinstance(value, dict) or set(value) != {"$run"} or not isinstance(value["$run"], dict):
        raise ValueError("运行配置应为仅包含 $run 的 JSON 对象。")
    options = value["$run"]
    if set(options) - {"mode", "args", "stdin", "files", "capture", "argv", "bindings"}:
        raise ValueError("$run 仅支持 mode、args、stdin、argv、files、capture 与 bindings。")
    mode = options.get("mode", "function")
    args = options.get("args", {})
    stdin = options.get("stdin", "")
    files = options.get("files", {})
    capture = options.get("capture", False)
    argv = options.get("argv", [])
    bindings = options.get("bindings", {})
    if mode not in ("function", "script"):
        raise ValueError("mode 应为 function 或 script。")
    if not isinstance(args, (list, dict)) or (mode == "script" and args):
        raise ValueError("args 须为对象或数组。script 模式请使用 stdin 传入输入。")
    if not isinstance(bindings, dict) or any(not name.isidentifier() for name in bindings) or (mode == "script" and bindings):
        raise ValueError("连线参数须为函数参数名到返回值的对象。")
    if not isinstance(stdin, str) or len(stdin) > MAX_TEXT:
        raise ValueError("stdin 须为文本。多行输入用换行分隔。")
    if not isinstance(files, dict) or len(files) > MAX_FILES or any(not isinstance(v, str) for v in files.values()):
        raise ValueError(f"files 须为相对路径到文本的对象，最多 {MAX_FILES} 个文件。")
    if not isinstance(capture, bool):
        raise ValueError("capture 须为 true 或 false。")
    if not isinstance(argv, list) or len(argv) > 64 or any(
        not isinstance(arg, str) or len(arg) > 500 or "\x00" in arg for arg in argv
    ):
        raise ValueError("argv 须为命令行参数字符串数组，最多 64 项。")
    normalized = {}
    for name, contents in files.items():
        try:
            path = workspace_path(name)
        except OSError as exc:
            raise ValueError(str(exc)) from exc
        if path in normalized:
            raise ValueError("文件路径重复：" + path)
        normalized[path] = contents
    if sum(map(len, normalized.values())) > MAX_TEXT:
        raise ValueError("输入文件内容过长。")
    return RunInput(mode, args, stdin, normalized, capture or mode == "script", argv, bindings)


class OutputBuffer(io.StringIO):
    def __init__(self, terminal=False):
        super().__init__()
        self.terminal = terminal
        self.revision = 0
        self.input_echoes = []

    def write(self, text):
        original_length = len(text)
        if self.terminal and "\x1b[" in text:
            # Retain the latest screen for programs that redraw from the cursor home.
            screen_start = 0
            for sequence in ANSI_CSI.finditer(text):
                parameters, command = sequence.groups()
                if (command in ("H", "f") and parameters in (None, "", "1;1")) or (
                    command == "J" and parameters == "2"
                ):
                    screen_start = sequence.end()
            if screen_start:
                self.seek(0)
                self.truncate()
                self.input_echoes.clear()
            text = ANSI_CSI.sub("", text[screen_start:])
        if self.tell() + len(text) > MAX_TEXT:
            raise ValueError("标准输出过长。")
        super().write(text)
        self.revision += 1
        return original_length

    def echo_input(self, value):
        if self.terminal and len(self.input_echoes) < 120:
            self.input_echoes.append((self.tell(), value[:240] + "\n"))

    def transcript(self):
        output = self.getvalue()
        if not self.input_echoes:
            return output
        parts, cursor = [], 0
        for offset, echo in sorted(self.input_echoes, key=lambda item: item[0]):
            if offset > len(output):
                break
            parts.extend((output[cursor:offset], echo))
            cursor = offset
        return "".join((*parts, output[cursor:]))

    def writelines(self, lines):
        for line in lines:
            self.write(line)


class WorkspaceFile(io.StringIO):
    def __init__(self, runtime, name, mode, initial, newline):
        super().__init__(initial, newline=newline)
        self.runtime = runtime
        self.name = name
        self.mode = mode
        self.can_read = mode.startswith("r") or "+" in mode
        self.can_write = not mode.startswith("r") or "+" in mode
        self.append_mode = mode.startswith("a")
        self.newline_setting = newline
        if self.append_mode:
            self.seek(0, io.SEEK_END)

    def readable(self):
        return not self.closed and self.can_read

    def writable(self):
        return not self.closed and self.can_write

    def read(self, size=-1):
        if not self.readable():
            raise io.UnsupportedOperation("文件未以可读模式打开。")
        return super().read(size)

    def readline(self, size=-1):
        if not self.readable():
            raise io.UnsupportedOperation("文件未以可读模式打开。")
        return super().readline(size)

    def readlines(self, hint=-1):
        if not self.readable():
            raise io.UnsupportedOperation("文件未以可读模式打开。")
        return super().readlines(hint)

    def __next__(self):
        line = self.readline()
        if not line:
            raise StopIteration
        return line

    def write(self, text):
        if not self.writable():
            raise io.UnsupportedOperation("文件未以可写模式打开。")
        if self.append_mode:
            self.seek(0, io.SEEK_END)
        length = len(text) + (text.count("\n") if self.newline_setting == "\r\n" else 0)
        self.runtime.check_file_capacity(self.name, max(len(self.getvalue()), self.tell() + length))
        written = super().write(text)
        self.runtime.save_file(self.name, self.getvalue())
        return written

    def writelines(self, lines):
        for line in lines:
            self.write(line)

    def truncate(self, size=None):
        if not self.writable():
            raise io.UnsupportedOperation("文件未以可写模式打开。")
        result = super().truncate(size)
        self.runtime.save_file(self.name, self.getvalue())
        return result


class ProgramRuntime:
    def __init__(self, config):
        self.stdin = io.StringIO(config.stdin, newline=None)
        self.lines_read = 0
        self.stdout = OutputBuffer(terminal=config.mode == "script")
        self.stderr = OutputBuffer(terminal=config.mode == "script")
        self.argv = ["main.py", *config.argv]
        self.started = time.perf_counter()
        self.simulated_sleep = 0.0
        self.files = config.files.copy()
        self.written = {}
        self.modules = {}

    def input(self, prompt=""):
        prompt = str(prompt)
        self.stdout.write(prompt)
        line = self.stdin.readline()
        if not line:
            raise StandardInputRequired(prompt)
        self.lines_read += 1
        # Echo supplied input into playback only, leaving real stdout available for grading.
        self.last_input = line.rstrip("\n")
        self.stdout.echo_input(self.last_input)
        return self.last_input

    def check_file_capacity(self, path, length):
        used = sum(len(text) for name, text in self.files.items() if name != path)
        if used + length > MAX_TEXT or (path not in self.files and len(self.files) >= MAX_FILES):
            raise OSError("工作区文件超出容量上限。")

    def save_file(self, path, contents):
        self.check_file_capacity(path, len(contents))
        self.files[path] = contents
        self.written[path] = contents

    def open(self, file, mode="r", buffering=-1, encoding=None, errors=None, newline=None):
        name = workspace_path(file)
        if not isinstance(mode, str):
            raise ValueError("文件模式须为文本。")
        normalized = mode.replace("t", "")
        if mode.count("t") > 1 or normalized not in ("r", "r+", "w", "w+", "a", "a+", "x", "x+"):
            raise ValueError("本工作区支持文本文件模式 r、w、a、x 以及对应的 + 模式。")
        if encoding and encoding.lower().replace("_", "-") not in ("utf-8", "utf8"):
            raise ValueError("工作区文本文件使用 UTF-8 编码。")
        if buffering == 0 or errors not in (None, "strict") or newline not in (None, "", "\n", "\r", "\r\n"):
            raise ValueError("此工作区不支持所选文本 I/O 选项。")
        if normalized[0] == "r" and name not in self.files:
            raise FileNotFoundError(name)
        if normalized[0] == "x" and name in self.files:
            raise FileExistsError(name)
        if normalized[0] in ("w", "x") or (normalized[0] == "a" and name not in self.files):
            self.save_file(name, "")
        return WorkspaceFile(self, name, normalized, self.files[name], newline)

    def path_type(self):
        runtime = self

        class Path(str):
            def __new__(cls, *parts):
                return str.__new__(cls, workspace_path("/".join(map(str, parts)) or ".", allow_root=True))

            def __truediv__(self, name):
                return Path(self, name)

            @property
            def name(self):
                return posixpath.basename(self)

            @property
            def parent(self):
                return Path(posixpath.dirname(self) or ".")

            @property
            def suffix(self):
                return posixpath.splitext(self)[1]

            def open(self, *args, **kwargs):
                return runtime.open(self, *args, **kwargs)

            def read_text(self, encoding="utf-8"):
                with self.open(encoding=encoding) as handle:
                    return handle.read()

            def write_text(self, data, encoding="utf-8"):
                with self.open("w", encoding=encoding) as handle:
                    return handle.write(data)

            def is_file(self):
                return self in runtime.files

            def exists(self):
                return self == "." or self.is_file() or any(path.startswith(self + "/") for path in runtime.files)

        return Path

    def parser_type(self):
        runtime = self

        class ArgumentParser(argparse.ArgumentParser):
            def __init__(self, *args, **kwargs):
                if not args:
                    kwargs.setdefault("prog", runtime.argv[0])
                super().__init__(*args, **kwargs)

            def parse_known_args(self, args=None, namespace=None):
                if args is None:
                    args = runtime.argv[1:]
                return super().parse_known_args(args, namespace)

            def _read_args_from_files(self, arg_strings):
                raise ValueError("请在运行参数中直接填写 argv。")

        return ArgumentParser

    def simulated_clock(self):
        return time.perf_counter() - self.started + self.simulated_sleep

    def sleep(self, seconds):
        seconds = float(seconds)
        if not math.isfinite(seconds) or seconds < 0:
            raise ValueError("暂停时间须为非负有限数值。")
        self.simulated_sleep += seconds

    def import_module(self, name, globals=None, locals=None, fromlist=(), level=0):
        if level or name not in AVAILABLE_IMPORTS:
            raise ImportError("当前运行环境不支持导入 " + name)
        if name == "os.path":
            parent = self.import_module("os")
            return parent.path if fromlist else parent
        if name not in self.modules:
            module = ModuleType(name)
            if name == "sys":
                module.stdin, module.stdout, module.stderr = self.stdin, self.stdout, self.stderr
                module.argv = self.argv
                module.exit = self.exit
            elif name == "os":
                # This facade describes a virtual terminal, with no host process/filesystem APIs.
                module.name, module.sep, module.linesep = "posix", "/", "\n"
                module.path = ModuleType("os.path")
                for attr in ("join", "split", "splitext", "dirname", "basename", "normpath"):
                    setattr(module.path, attr, getattr(posixpath, attr))
                path_type = self.path_type()
                module.path.exists = lambda path: path_type(path).exists()
                module.path.isfile = lambda path: path_type(path).is_file()
            elif name == "shutil":
                module.get_terminal_size = lambda fallback=(80, 24): TerminalSize(*fallback)
            elif name == "argparse":
                module.ArgumentParser = self.parser_type()
                for attr in ("ArgumentError", "ArgumentTypeError", "Namespace", "Action",
                             "HelpFormatter", "ArgumentDefaultsHelpFormatter", "RawTextHelpFormatter",
                             "RawDescriptionHelpFormatter", "REMAINDER", "SUPPRESS"):
                    setattr(module, attr, getattr(argparse, attr))
            elif name == "time":
                module.perf_counter = module.monotonic = self.simulated_clock
                module.sleep = self.sleep
            elif name == "pathlib":
                module.Path = self.path_type()
            elif name == "random":
                instance = random.Random(0)
                module.Random = random.Random
                for item in ("random", "seed", "randint", "randrange", "choice", "choices", "shuffle", "sample", "uniform"):
                    setattr(module, item, getattr(instance, item))
            else:
                public = importlib.import_module(name)
                for item in EXPORTS[name]:
                    if hasattr(public, item):
                        setattr(module, item, getattr(public, item))
            self.modules[name] = module
        return self.modules[name]

    @staticmethod
    def exit(status=None):
        raise SystemExit(status)

    def extra_builtins(self):
        return {
            "__import__": self.import_module, "__build_class__": builtins.__build_class__,
            "input": self.input, "open": self.open, "exit": self.exit,
            "object": object, "super": super, "property": property, "staticmethod": staticmethod,
            "classmethod": classmethod, "type": type, "iter": iter, "next": next,
            "callable": callable, "repr": repr, "slice": slice, "format": format, "frozenset": frozenset,
            "EOFError": EOFError, "OSError": OSError, "FileNotFoundError": FileNotFoundError,
            "StopIteration": StopIteration, "RuntimeError": RuntimeError, "ImportError": ImportError,
        }
