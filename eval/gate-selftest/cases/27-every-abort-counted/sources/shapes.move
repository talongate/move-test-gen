module pkg::shapes {
    const EOne: u64 = 1;
    const EThree: u64 = 3;
    const EFour: u64 = 4;
    const EFive: u64 = 5;
    const ESix: u64 = 6;
    const ESeven: u64 = 7;
    const EEight: u64 = 8;
    const ENine: u64 = 9;
    const EEleven: u64 = 11;
    const ETwelve: u64 = 12;
    const EThirteen: u64 = 13;
    const EFourteen: u64 = 14;
    const ESpan: u64 = 15;
    const ELabelArg: u64 = 16;
    const EPath: u64 = 17;

    // Stand-ins for the names the negative cases below use.
    fun aborts(x: u64): u64 { x + 1 }
    fun will_abort(x: u64): u64 { x + 2 }
    fun abort_code(x: u64): u64 { x + 3 }

    // The base forms: an assert and a coded abort. Both are paired by the test below.
    public fun base(x: u64) {
        assert!(x > 0, EOne);
        if (x > 9) abort EOne;
    }

    // Two aborts on one line, in braces.
    public fun braced(a: bool) {
        if (a) { abort EThree } else { abort EFour }
    }

    // Two aborts on one line, without braces.
    public fun flat(b: bool, c: bool) {
        if (b) abort EFive; if (c) abort ESix;
    }

    // `abort` followed directly by `(`, with no whitespace.
    public fun paren() {
        abort(ESeven)
    }

    // The code sits on the line after `abort`.
    public fun nextline(d: bool) {
        if (d) abort
            EEight;
    }

    // An assert on a line that also carries a block label.
    public fun labelled(v: vector<u64>) {
        let i = 0;
        'outer: while (i < 3) { assert!(*vector::borrow(&v, i) > 0, ENine); i = i + 1; if (i > 5) break 'outer };
    }

    // An abort inside the arguments of an assert is a site as well.
    public fun nested(x: u64) {
        assert!(x > 0 || abort ETwelve, EEleven);
    }

    // An assert inside a macro lambda on the same row is not a site of its own:
    // only the outer assert is.
    public fun nested_assert(v: vector<u64>) {
        assert!(v.all!(|x| { assert!(*x > 0, EThirteen); true }), EFourteen);
    }

    // A string that runs over two rows; the abort after its closing quote is a site.
    public fun spans(x: u64) {
        let _s = b"first
second"; if (x > 9) abort ESpan;
    }

    // A bare abort before `else` takes no code: `else` is not one.
    public fun bare_else(a: bool, x: u64): u64 {
        if (a) abort
        else x
    }

    // A `'` opens a label, not a string: the `//` comment after it is still a comment.
    public fun label_comment() {
        'b: loop { break }; // abort EGone
    }

    // A `'` opens a label, not a string: the block comment after it is still blank.
    public fun label_block() {
        'd: loop { break }; /* assert!(true, EOld); */
    }

    // A label inside an assert's arguments: the assert closes and reads its code.
    public fun label_arg() {
        assert!('c: loop { break true },
            ELabelArg);
    }

    // A module-qualified abort code takes its last segment.
    public fun path_code(x: u64) {
        if (x > 99) abort pkg::shapes::EPath;
    }

    // Not sites: string literals, names that only contain `abort`, comments, a bare abort.
    public fun negatives(x: u64) {
        let s = b"will abort soon";
        let t = "abort EStr";
        let n = aborts(x) + will_abort(x) + abort_code(x);
        // abort ECommented
        /* abort EBlock */
        if (x > 99) abort;
        let _ = (s, t, n);
    }
}
