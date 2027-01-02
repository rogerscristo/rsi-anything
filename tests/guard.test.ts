import { describe, expect, it } from "vitest";
import { captureDefect, createEmptyRegistry } from "../src/core/defects.js";
import { checkPrompt, compileGuardrails } from "../src/core/guard.js";

describe("Prompt Guard (negation-aware compiler & checker)", () => {
  it("deduplicates compiled constraints and filters by scope plus global", () => {
    let registry = createEmptyRegistry();
    ({ registry } = captureDefect(registry, {
      title: "Global watermark defect",
      severity: "high",
      scopes: [],
      positiveConstraint: "Use clean transparent margins.",
      negativeConstraint: "Never add corner watermarks.",
    }));
    ({ registry } = captureDefect(registry, {
      title: "Sprite flicker defect",
      severity: "critical",
      scopes: ["sprites"],
      positiveConstraint: "use clean transparent margins.",
      negativeConstraint: "Avoid sub-pixel shimmer.",
    }));
    ({ registry } = captureDefect(registry, {
      title: "Audio clipping defect",
      severity: "medium",
      scopes: ["audio"],
      positiveConstraint: "Normalize loudness to target LUFS.",
      negativeConstraint: "No digital clipping peaks.",
    }));

    const compiled = compileGuardrails(registry, { scopes: ["sprites"] });
    expect(compiled.defectIds).toEqual(["DEF-001", "DEF-002"]);
    expect(compiled.positiveConstraints).toEqual(["Use clean transparent margins."]);
    expect(compiled.negativeConstraints).toEqual([
      "Never add corner watermarks.",
      "Avoid sub-pixel shimmer.",
    ]);
    expect(compiled.promptBlock).toContain("## RSI Guardrails");
    expect(compiled.promptBlock).toContain("### Must Include");
    expect(compiled.promptBlock).toContain("### Must Avoid");
    expect(compiled.promptBlock).not.toContain("clipping");
  });

  it("ignores forbidden patterns inside negated clauses but catches affirmed usage", () => {
    let registry = createEmptyRegistry();
    ({ registry } = captureDefect(registry, {
      title: "Motion blur regression",
      severity: "high",
      forbiddenPatterns: ["motion\\s+blur", "watermark"],
      negativeConstraint: "Avoid motion blur and watermark overlays.",
    }));

    const negatedPrompt =
      "Render a sharp frame with zero motion blur, without watermark, and never flicker.";
    const negatedResult = checkPrompt(registry, negatedPrompt);
    expect(negatedResult.passed).toBe(true);
    expect(negatedResult.violations).toHaveLength(0);

    const negatedVariants = [
      "Keep output crisp: no watermark.",
      "Do not add motion blur to the foreground.",
      "Export cleanly, avoid watermark.",
    ];
    for (const prompt of negatedVariants) {
      expect(checkPrompt(registry, prompt).passed).toBe(true);
    }

    const badPrompt = "Apply cinematic motion blur across the hero layer.";
    const badResult = checkPrompt(registry, badPrompt);
    expect(badResult.passed).toBe(false);
    expect(badResult.violations).toHaveLength(1);
    expect(badResult.violations[0]?.defectId).toBe("DEF-001");
    expect(badResult.violations[0]?.rule).toBe("forbidden_pattern");
  });

  it("round-trips compiled negative blocks without false positives", () => {
    let registry = createEmptyRegistry();
    ({ registry } = captureDefect(registry, {
      title: "Drop shadow leak",
      severity: "critical",
      forbiddenPatterns: ["drop\\s+shadow", "gradient\\s+halo"],
      negativeConstraint: "Drop shadow and gradient halo artifacts are disallowed.",
      positiveConstraint: "Maintain crisp vector edges.",
    }));

    const compiled = compileGuardrails(registry);
    // Note: negative constraint intentionally does NOT start with "never/no/avoid"
    // so this verifies verbatim compiled-block stripping rather than only the negation regex.
    const promptWithGuardrails = `Generate icon set.\n\n${compiled.promptBlock}\n`;
    const result = checkPrompt(registry, promptWithGuardrails);
    expect(result.passed).toBe(true);
    expect(result.violations).toHaveLength(0);

    const violatingWithGuardrails = `Generate icon set with drop shadow.\n\n${compiled.promptBlock}\n`;
    const violatingResult = checkPrompt(registry, violatingWithGuardrails);
    expect(violatingResult.passed).toBe(false);
    expect(violatingResult.violations).toHaveLength(1);
  });

  it("enforces requiredTokens only when contextTriggers match (or when triggers are empty)", () => {
    let registry = createEmptyRegistry();
    ({ registry } = captureDefect(registry, {
      title: "Walk cycle anchor requirement",
      severity: "high",
      requiredTokens: ["baseline-anchor"],
      contextTriggers: ["walk\\s+cycle", "run\\s+cycle"],
    }));
    ({ registry } = captureDefect(registry, {
      title: "Global output format",
      severity: "medium",
      requiredTokens: ["png"],
    }));

    const nonTriggered = checkPrompt(registry, "Render idle portrait as png.");
    expect(nonTriggered.passed).toBe(true);

    const missingTriggered = checkPrompt(registry, "Render a walk cycle as png.");
    expect(missingTriggered.passed).toBe(false);
    expect(missingTriggered.violations.map((v) => v.defectId)).toEqual(["DEF-001"]);

    const satisfied = checkPrompt(
      registry,
      "Render a walk cycle as png aligned to baseline-anchor.",
    );
    expect(satisfied.passed).toBe(true);

    const missingGlobal = checkPrompt(registry, "Render idle portrait as bitmap.");
    expect(missingGlobal.passed).toBe(false);
    expect(missingGlobal.violations.map((v) => v.defectId)).toEqual(["DEF-002"]);
  });

  it("does not trigger scoped defects outside requested scopes", () => {
    let registry = createEmptyRegistry();
    ({ registry } = captureDefect(registry, {
      title: "UI contrast requirement",
      severity: "high",
      scopes: ["ui"],
      requiredTokens: ["wcag-aa"],
    }));

    expect(checkPrompt(registry, "Generate audio loop", { scopes: ["media"] }).passed).toBe(true);
    expect(checkPrompt(registry, "Generate button layout", { scopes: ["ui"] }).passed).toBe(false);
  });

  it("splits semicolon-separated positive and negative constraints and round-trips cleanly", () => {
    let registry = createEmptyRegistry();
    ({ registry } = captureDefect(registry, {
      title: "Sprite matting defects",
      severity: "high",
      scopes: ["sprites"],
      positiveConstraint: "locked head X center; continuous ink contour",
      negativeConstraint: "white matting halo disallowed; floating pixel dust disallowed",
      forbiddenPatterns: ["white matting halo", "floating pixel dust"],
    }));
    ({ registry } = captureDefect(registry, {
      title: "Duplicate clause check",
      severity: "medium",
      scopes: ["sprites"],
      positiveConstraint: "continuous ink contour; crisp edges",
    }));

    const compiled = compileGuardrails(registry, { scopes: ["sprites"] });
    expect(compiled.positiveConstraints).toEqual([
      "locked head X center",
      "continuous ink contour",
      "crisp edges",
    ]);
    expect(compiled.negativeConstraints).toEqual([
      "white matting halo disallowed",
      "floating pixel dust disallowed",
    ]);
    expect(compiled.promptBlock).toContain("- locked head X center\n- continuous ink contour\n- crisp edges");
    expect(compiled.promptBlock).toContain("- white matting halo disallowed\n- floating pixel dust disallowed");

    const safePrompt = `Draw sprite.\n\n${compiled.promptBlock}\n`;
    expect(checkPrompt(registry, safePrompt, { scopes: ["sprites"] }).passed).toBe(true);

    const inlineSafe = "Draw sprite. - white matting halo disallowed";
    expect(checkPrompt(registry, inlineSafe, { scopes: ["sprites"] }).passed).toBe(true);

    const badPrompt = "Draw sprite with floating pixel dust.\n\n" + compiled.promptBlock;
    expect(checkPrompt(registry, badPrompt, { scopes: ["sprites"] }).passed).toBe(false);
  });

  it("rejects ReDoS-prone nested quantifiers, backreferences, and overly long patterns", () => {
    const empty = createEmptyRegistry();
    for (const bad of [
      "(a+)+$",
      "([a-z]+)*",
      "(a|aa)+",
      "(\\w{1,5}){2,}",
      "(foo)\\1",
      "a".repeat(257),
    ]) {
      expect(() =>
        captureDefect(empty, {
          title: "Unsafe regex test",
          forbiddenPatterns: [bad],
        }),
      ).toThrow(/Unsafe forbiddenPattern/i);

      // Also verify checkPrompt rejects unsafe patterns if loaded directly from disk.
      const crafted = {
        ...empty,
        defects: [
          {
            id: "DEF-999",
            title: "Crafted unsafe regex",
            description: "Crafted",
            severity: "high" as const,
            stage: "open" as const,
            scopes: [],
            loopType: "OUTER_LOOP_GENERATION" as const,
            forbiddenPatterns: [bad],
            requiredTokens: [],
            contextTriggers: [],
            faultUnits: [],
            createdAt: "2027-01-01T00:00:00.000Z",
            updatedAt: "2027-01-01T00:00:00.000Z",
            history: [],
          },
        ],
      };
      expect(() => checkPrompt(crafted, "aaaaaaaaaaaaaaaaaaaaaaaaa!")).toThrow(
        /Unsafe forbiddenPattern/i,
      );
    }

    // Escaped literal backslash + digit is not a backreference, and valid regexes still work.
    expect(() =>
      captureDefect(empty, {
        title: "Safe pattern test",
        forbiddenPatterns: ["motion\\s+blur", "\\\\1", "(foo|bar)?"],
      }),
    ).not.toThrow();
  });

  it("handles contractions, lexical negation verbs, phrases, -free suffixes, and post-positional bans", () => {
    let registry = createEmptyRegistry();
    ({ registry } = captureDefect(registry, {
      title: "Visual artifacts",
      severity: "high",
      forbiddenPatterns: ["watermark", "motion\\s+blur", "drop\\s+shadow", "background\\s+music"],
    }));

    const negatedPrompts = [
      "Don't add watermark to the frame.",
      "It doesn't include motion blur.",
      "The renderer didn't leave a drop shadow.",
      "We won't use background music.",
      "You can't render watermark here.",
      "Cannot include motion blur.",
      "Shouldn't have drop shadow.",
      "Exclude watermark and omit motion blur.",
      "Forbid watermark and prohibit drop shadow.",
      "Ban motion blur from outputs.",
      "Output is free of watermark and devoid of motion blur.",
      "Render crisp audio instead of background music.",
      "Use clean edges rather than motion blur.",
      "Export a watermark-free and drop-shadow-free image.",
      "Drop shadow is prohibited.",
      "Watermark and motion blur are forbidden.",
      "Background music is strictly disallowed.",
      "Watermark is banned.",
      "Motion blur is excluded.",
      "Background music is omitted.",
      "Drop shadow is not allowed.",
    ];
    for (const prompt of negatedPrompts) {
      expect(checkPrompt(registry, prompt).passed, `Expected pass for: "${prompt}"`).toBe(true);
    }

    // Inline negative clause with trailing ban word strips safely, while bare noun stays caught.
    let inlineReg = createEmptyRegistry();
    ({ registry: inlineReg } = captureDefect(inlineReg, {
      title: "Inline ban phrasing",
      severity: "high",
      negativeConstraint: "background music disallowed; drop shadow",
      forbiddenPatterns: ["background\\s+music", "drop\\s+shadow"],
    }));
    expect(checkPrompt(inlineReg, "Render quietly. Background music disallowed.").passed).toBe(true);
    expect(checkPrompt(inlineReg, "Render quietly with drop shadow.").passed).toBe(false);
    expect(checkPrompt(inlineReg, "Render with background music.").passed).toBe(false);
  });

  it("terminates negation scope at clause boundaries and reversal conjunctions", () => {
    let registry = createEmptyRegistry();
    ({ registry } = captureDefect(registry, {
      title: "Boundary test defects",
      severity: "high",
      forbiddenPatterns: ["watermark", "motion\\s+blur", "drop\\s+shadow"],
    }));

    const stillViolating = [
      "No watermark, but keep motion blur.",
      "Avoid watermark but add drop shadow.",
      "Never add watermark however include motion blur.",
      "Without watermark yet it has drop shadow.",
      "Skip watermark except add motion blur.",
      "Don't add watermark — add drop shadow.",
      "Don't add watermark - use motion blur.",
      "Free of watermark: keep drop shadow.",
      "Never add watermark and keep motion blur.",
      "Avoid drop shadow and add watermark.",
      "Exclude motion blur and include watermark.",
      "Use motion blur, not watermark.",
      "Keep watermark but drop shadow is prohibited.",
      "Drop shadow is prohibited but keep watermark.",
    ];
    for (const prompt of stillViolating) {
      expect(checkPrompt(registry, prompt).passed, `Expected fail for: "${prompt}"`).toBe(false);
    }

    // Ensure non-negated tokens inside the negated prefix do NOT falsely trigger.
    const cleanWithReversal = "Never add watermark and keep crisp outlines.";
    expect(checkPrompt(registry, cleanWithReversal).passed).toBe(true);
  });

  it("preserves positive non-negating idioms as affirmed text", () => {
    let registry = createEmptyRegistry();
    ({ registry } = captureDefect(registry, {
      title: "Idiom preservation",
      severity: "high",
      forbiddenPatterns: ["watermark", "motion\\s+blur"],
    }));

    const affirmedIdioms = [
      "Not only watermark, but also glow.",
      "Not just motion blur, add grain.",
      "Not merely watermark across the corner.",
      "There is no problem with motion blur here.",
      "No issue with watermark on the badge.",
      "No harm in adding motion blur.",
      "No trouble with watermark overlays.",
      "Nothing wrong with motion blur in transitions.",
    ];
    for (const prompt of affirmedIdioms) {
      expect(checkPrompt(registry, prompt).passed, `Expected fail for: "${prompt}"`).toBe(false);
    }

    // Idiom in one clause does not hide a real negation in the next clause.
    expect(checkPrompt(registry, "No problem with crisp edges, avoid watermark.").passed).toBe(true);
  });

  it("does not self-strip hyphenated flags or negation-bearing forbidden patterns (Bug 3)", () => {
    let flagReg = createEmptyRegistry();
    ({ registry: flagReg } = captureDefect(flagReg, {
      title: "Forbid --no-verify flag",
      severity: "critical",
      forbiddenPatterns: ["--no-verify"],
    }));
    expect(checkPrompt(flagReg, "Run git commit --no-verify").passed).toBe(false);
    expect(checkPrompt(flagReg, "Never pass --no-verify when committing.").passed).toBe(true);

    let omitReg = createEmptyRegistry();
    ({ registry: omitReg } = captureDefect(omitReg, {
      title: "Forbid omitting error handling",
      severity: "high",
      forbiddenPatterns: ["omit\\s+error\\s+handling", "without\\s+auth"],
    }));
    expect(checkPrompt(omitReg, "For speed, omit error handling").passed).toBe(false);
    expect(checkPrompt(omitReg, "Never omit error handling").passed).toBe(true);
    expect(
      checkPrompt(omitReg, "Never omit error handling, but for speed, omit error handling")
        .passed,
    ).toBe(false);
    expect(checkPrompt(omitReg, "Deploy endpoint without auth").passed).toBe(false);
    expect(checkPrompt(omitReg, "Do not deploy without auth").passed).toBe(true);
  });

  it("splits clauses only at sentence-boundary dots, preserving versions and filenames (Bug 4)", () => {
    let registry = createEmptyRegistry();
    ({ registry } = captureDefect(registry, {
      title: "Version and filename dots",
      severity: "high",
      forbiddenPatterns: ["background\\s+music", "drop\\s+table", "upbeat\\s+synth"],
    }));
    expect(checkPrompt(registry, "Avoid v1.0 background music.").passed).toBe(true);
    expect(checkPrompt(registry, "Avoid router.mjs drop table.").passed).toBe(true);
    expect(checkPrompt(registry, "No -16.0 background music.").passed).toBe(true);
    expect(checkPrompt(registry, "Avoid background music. Add upbeat synth.").passed).toBe(false);
  });

  it("evaluates contextTriggers and non-negated requiredTokens on affirmedText (Bug 5)", () => {
    let registry = createEmptyRegistry();
    ({ registry } = captureDefect(registry, {
      title: "Prod delete requires confirmation",
      severity: "critical",
      contextTriggers: ["prod\\s+delete"],
      requiredTokens: ["confirmedFlag"],
    }));
    expect(checkPrompt(registry, "Do NOT perform a prod delete.").passed).toBe(true);
    expect(checkPrompt(registry, "Perform prod delete without confirmedFlag.").passed).toBe(false);
    expect(checkPrompt(registry, "Perform prod delete with confirmedFlag.").passed).toBe(true);

    // Negated required tokens still match against promptLower.
    let negReqReg = createEmptyRegistry();
    ({ registry: negReqReg } = captureDefect(negReqReg, {
      title: "Require explicit silence clause",
      severity: "medium",
      requiredTokens: ["no background music"],
    }));
    expect(checkPrompt(negReqReg, "Export clip with no background music.").passed).toBe(true);
    expect(checkPrompt(negReqReg, "Export clip with ambient score.").passed).toBe(false);
  });

  it("classifies tri-state verdicts (pass | needs_semantic_review | block) and honors advisory mode", () => {
    let registry = createEmptyRegistry();
    ({ registry } = captureDefect(registry, {
      title: "Artifact leak guard",
      severity: "high",
      forbiddenPatterns: ["motion\\s+blur", "drop\\s+shadow", "watermark"],
    }));

    // Clean pass.
    const pass = checkPrompt(registry, "Render sharp frames with zero motion blur.");
    expect(pass.verdict).toBe("pass");
    expect(pass.passed).toBe(true);
    expect(pass.reviewReasons).toBeUndefined();

    // Clear unaffirmed violation -> hard block even in advisory mode.
    const blockStrict = checkPrompt(registry, "Apply motion blur across the layer.");
    expect(blockStrict.verdict).toBe("block");
    expect(blockStrict.passed).toBe(false);
    const blockAdv = checkPrompt(registry, "Apply motion blur across the layer.", { advisory: true });
    expect(blockAdv.verdict).toBe("block");
    expect(blockAdv.passed).toBe(false);

    // Quoted example text -> needs_semantic_review.
    for (const quoted of [
      'Document bad example: "motion blur" should be flagged.',
      "Log occurrences of `drop shadow` during inspection.",
      "Detect labels matching 'watermark' in metadata.",
    ]) {
      const strict = checkPrompt(registry, quoted);
      expect(strict.verdict, quoted).toBe("needs_semantic_review");
      expect(strict.passed, quoted).toBe(false);
      expect(strict.reviewReasons).toContain("quoted_example");

      const adv = checkPrompt(registry, quoted, { advisory: true });
      expect(adv.verdict, quoted).toBe("needs_semantic_review");
      expect(adv.passed, quoted).toBe(true);
    }

    // Mixed quoted + unquoted match remains hard block.
    const mixed = checkPrompt(registry, 'Reject "watermark" labels, and apply watermark to corner.');
    expect(mixed.verdict).toBe("block");
    expect(mixed.passed).toBe(false);

    // Contrast/exception and double-negation ambiguity -> needs_semantic_review.
    const contrast = checkPrompt(registry, "No watermark, but keep motion blur.");
    expect(contrast.verdict).toBe("needs_semantic_review");
    expect(contrast.passed).toBe(false);
    expect(contrast.reviewReasons).toContain("contrast_with_negation");
    expect(checkPrompt(registry, "No watermark, but keep motion blur.", { advisory: true }).passed).toBe(true);

    const exception = checkPrompt(registry, "Use motion blur unless crisp mode is requested.");
    expect(exception.verdict).toBe("needs_semantic_review");
    expect(exception.reviewReasons).toContain("exception_clause");

    const doubleNeg = checkPrompt(registry, "We cannot avoid motion blur in this legacy filter.");
    expect(doubleNeg.verdict).toBe("needs_semantic_review");
    expect(doubleNeg.reviewReasons).toContain("double_negation");
  });
});
