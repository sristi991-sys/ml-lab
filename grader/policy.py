"""Static checks before anything runs. Gives friendly messages, and a first filter."""
import ast

ALLOWED = {"numpy", "math", "collections", "functools", "itertools", "typing", "__future__"}
BANNED_NAMES = {"eval", "exec", "compile", "open", "input", "breakpoint", "globals", "locals", "vars",
                "getattr", "setattr", "delattr", "exit", "quit", "memoryview"}
BANNED_ATTRS = {"tofile", "fromfile", "loadtxt", "savetxt", "genfromtxt", "memmap", "ctypeslib", "ctypes",
                "f2py", "hub", "save", "savez", "load", "func_globals", "gi_frame", "tb_frame", "f_globals",
                "f_builtins", "f_locals", "cr_frame"}


def check(code, *, torch=False, forbidden=()):
    """Returns None if fine, else {"kind", "message", "line"}."""
    try:
        tree = ast.parse(code)
    except (SyntaxError, ValueError, RecursionError, MemoryError) as e:
        return {"kind": "compile_error", "message": f"{type(e).__name__}: {getattr(e, 'msg', e)}",
                "line": getattr(e, "lineno", None)}
    allowed = ALLOWED | ({"torch"} if torch else set())

    def blocked(node, message):
        return {"kind": "blocked", "message": message, "line": getattr(node, "lineno", None)}

    for n in ast.walk(tree):
        names = []
        if isinstance(n, ast.Import):
            names = [a.name for a in n.names]
        elif isinstance(n, ast.ImportFrom):
            if n.level:
                return blocked(n, "Relative imports are not available.")
            names = [n.module or ""]
            for a in n.names:
                if a.name in forbidden or a.name in BANNED_ATTRS:
                    return blocked(n, f"`{a.name}` is not allowed here. Implement it yourself.")
        for m in names:
            if m.split(".")[0] not in allowed:
                return blocked(n, f"`import {m}` is not available. You can use: {', '.join(sorted(allowed - {'__future__'}))}.")
            if set(m.split(".")) & (set(forbidden) | BANNED_ATTRS):
                return blocked(n, f"`{m}` is not allowed here. Implement it yourself.")
        if isinstance(n, ast.Name) and (n.id in BANNED_NAMES or n.id.startswith("__") and n.id != "__name__"):
            return blocked(n, f"`{n.id}` is not available in submissions.")
        if isinstance(n, ast.Attribute):
            if n.attr in forbidden:
                return blocked(n, f"`{n.attr}` does the exercise for you. Implement it yourself.")
            if n.attr in BANNED_ATTRS or n.attr.startswith("__"):
                return blocked(n, f"`.{n.attr}` is not available in submissions.")
    return None
