# Forge dialogue text

In the Dialogue tab, use **Import Text…** to open an Ink-style `.ink` or `.txt` file. With a dialogue already open, import replaces its graph after confirmation. **Export Text…** writes the current dialogue as `.ink`.

```ink
EXTERNAL forge_condition(script)

// Start at the dock.
{
    - forge_condition("can_dock"):
        -> dock
    - else:
        -> DONE
}

=== dock ===
Welcome aboard. # @speaker dockmaster # @listener PLAYER # @vo dock_01 # @action log_arrival
+ [Where are we?] # @comment "Main route"
    This is the cargo deck. # @sound docking_alarm # @node.Delay DWORD 1500
    ++ [Thanks.] -> DONE
* [Leave.] -> END

/* Both choice markers create repeatable replies in KotOR. */
```

Knots use names alone. A divert before the first knot sets the starting entry. With no opening divert or prose, Forge starts at the first entry knot. Plain lines become entries, and `*` and `+` lines become replies. Indent the next entry beneath a reply. Divert to a named knot with `-> name` or end the conversation with `-> DONE` or `-> END`. Use `//` for line comments and `/* … */` for block comments. Quote text containing literal markup or line breaks as a JSON string.

## Inline metadata

- Speaker and listener tags use `# @speaker dockmaster` and `# @listener PLAYER`. Other shortcuts are `@vo`, `@sound`, `@comment`, and `@quest`. Put a separate `#` before each tag.
- `# @action on_arrival mark_visit` sets up to two action scripts on a line. `# @condition has_pass && !is_blocked` sets one or two scripts on a choice or divert. Use `&&` or `||` and prefix a script with `!` to negate it. Use `-` as a placeholder when supplying only the second script. Opening tags `# @end finish_talk` and `# @abort abort_talk` set conversation scripts.
- Additional GFF fields use `# @node.Field TYPE value`, `# @link.Field TYPE value`, or a standalone `# @root.Field TYPE value` before the first knot. For example, `# @node.CameraID INT 3` sets a camera ID and `# @link.Param1 INT 5` sets a condition parameter. Export includes supported scalar fields with their stored types. Types include `BYTE`, `CHAR`, `WORD`, `SHORT`, `DWORD`, `INT`, `FLOAT`, `DOUBLE`, `CEXOSTRING`, and `RESREF`.

Forge exports the displayed dialogue text. Localization tables and structured fields such as animation lists require the original `.dlg`. Forge reads this subset of Ink directly.

## Conditional branches after a reply

Use an Ink conditional block beneath the reply. Both engines evaluate the arms from top to bottom and take the first match. An `else` arm is an unconditional fallback and must be last.

```ink
EXTERNAL has_pass()
EXTERNAL is_expected()

-> checkpoint

=== checkpoint ===
State your business.
+ [I'd like to enter.]
    {
        - has_pass():
            -> admit
        - is_expected():
            -> question
        - else:
            -> refuse
    }

=== admit ===
Go on through.
-> END

=== question ===
Who sent you?
-> END

=== refuse ===
You'll need a pass.
-> END
```

A zero-argument call such as `has_pass()` maps to the KotOR condition script with the same ResRef. A KotOR script ResRef can be at most 16 characters. For a longer Ink function name, specify a shorter compiled KotOR script with `# @condition`. For KotOR II, Forge can also map a pair of calls joined by `and` or `or`, with optional `not`. For KotOR I, use a single condition script that implements any combined or negated checks. To use a richer Ink expression, put its KotOR equivalent before the divert. This placement works in both Ink and Forge.

```ink
        - reputation >= 10 and not blacklisted:
            # @condition may_enter -> admit
```

Define any Ink variables or external functions in the Ink story or host, and provide the named condition scripts in the KotOR module. Forge maps script references into the dialogue and leaves their implementations to each game. On export, Forge emits ordered Ink blocks and calls `forge_condition("script_resref")`. Bind that external function in your Ink host to evaluate the corresponding condition. Arbitrary Ink expressions are represented by their mapped KotOR scripts after a round trip through `.dlg`.
