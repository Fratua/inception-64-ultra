// ABOUTME: Easing functions for smooth animation interpolation.
// ABOUTME: Provides standard easing curves (linear, ease-in, ease-out, elastic, etc.).

/**
 * An easing function takes a progress value t (0-1) and returns the eased value.
 */
export type EasingFunction = (t: number) => number;

/**
 * Standard easing functions for animations.
 * All functions take t in [0, 1] and return a value typically in [0, 1].
 */
export const Easing = {
  /**
   * Linear interpolation - no easing.
   */
  linear: (t: number): number => t,

  /**
   * Quadratic ease-in - starts slow, accelerates.
   */
  easeInQuad: (t: number): number => t * t,

  /**
   * Quadratic ease-out - starts fast, decelerates.
   */
  easeOutQuad: (t: number): number => t * (2 - t),

  /**
   * Quadratic ease-in-out - slow start and end, fast middle.
   */
  easeInOutQuad: (t: number): number =>
    t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t,

  /**
   * Cubic ease-in - starts slow, accelerates faster than quadratic.
   */
  easeInCubic: (t: number): number => t * t * t,

  /**
   * Cubic ease-out - starts fast, decelerates more than quadratic.
   */
  easeOutCubic: (t: number): number => {
    const t1 = t - 1;
    return t1 * t1 * t1 + 1;
  },

  /**
   * Cubic ease-in-out - smooth S-curve.
   */
  easeInOutCubic: (t: number): number =>
    t < 0.5 ? 4 * t * t * t : (t - 1) * (2 * t - 2) * (2 * t - 2) + 1,

  /**
   * Quartic ease-in - starts very slow, accelerates sharply.
   */
  easeInQuart: (t: number): number => t * t * t * t,

  /**
   * Quartic ease-out - starts fast, decelerates sharply.
   */
  easeOutQuart: (t: number): number => {
    const t1 = t - 1;
    return 1 - t1 * t1 * t1 * t1;
  },

  /**
   * Quartic ease-in-out - very smooth S-curve.
   */
  easeInOutQuart: (t: number): number =>
    t < 0.5 ? 8 * t * t * t * t : 1 - 8 * (t - 1) * (t - 1) * (t - 1) * (t - 1),

  /**
   * Exponential ease-in - starts extremely slow.
   */
  easeInExpo: (t: number): number =>
    t === 0 ? 0 : Math.pow(2, 10 * (t - 1)),

  /**
   * Exponential ease-out - ends extremely slow.
   */
  easeOutExpo: (t: number): number =>
    t === 1 ? 1 : 1 - Math.pow(2, -10 * t),

  /**
   * Exponential ease-in-out - extreme acceleration/deceleration.
   */
  easeInOutExpo: (t: number): number => {
    if (t === 0) return 0;
    if (t === 1) return 1;
    if (t < 0.5) return Math.pow(2, 20 * t - 10) / 2;
    return (2 - Math.pow(2, -20 * t + 10)) / 2;
  },

  /**
   * Circular ease-in - accelerates along a quarter circle.
   */
  easeInCirc: (t: number): number => 1 - Math.sqrt(1 - t * t),

  /**
   * Circular ease-out - decelerates along a quarter circle.
   */
  easeOutCirc: (t: number): number => Math.sqrt(1 - (t - 1) * (t - 1)),

  /**
   * Circular ease-in-out - follows a half circle.
   */
  easeInOutCirc: (t: number): number =>
    t < 0.5
      ? (1 - Math.sqrt(1 - 4 * t * t)) / 2
      : (Math.sqrt(1 - (2 * t - 2) * (2 * t - 2)) + 1) / 2,

  /**
   * Back ease-in - overshoots start slightly, then accelerates.
   */
  easeInBack: (t: number): number => {
    const s = 1.70158;
    return t * t * ((s + 1) * t - s);
  },

  /**
   * Back ease-out - overshoots end, then settles.
   */
  easeOutBack: (t: number): number => {
    const s = 1.70158;
    const t1 = t - 1;
    return t1 * t1 * ((s + 1) * t1 + s) + 1;
  },

  /**
   * Back ease-in-out - overshoots both ends.
   */
  easeInOutBack: (t: number): number => {
    const s = 1.70158 * 1.525;
    if (t < 0.5) {
      return (2 * t * 2 * t * ((s + 1) * 2 * t - s)) / 2;
    }
    const t1 = 2 * t - 2;
    return (t1 * t1 * ((s + 1) * t1 + s) + 2) / 2;
  },

  /**
   * Elastic ease-in - wobbles at start like a spring.
   */
  easeInElastic: (t: number): number => {
    if (t === 0) return 0;
    if (t === 1) return 1;
    const p = 0.3;
    const s = p / 4;
    const t1 = t - 1;
    return -Math.pow(2, 10 * t1) * Math.sin(((t1 - s) * (2 * Math.PI)) / p);
  },

  /**
   * Elastic ease-out - wobbles at end like a spring settling.
   * Useful for branch flush animation "snap back" effect.
   */
  easeOutElastic: (t: number): number => {
    if (t === 0) return 0;
    if (t === 1) return 1;
    const p = 0.3;
    const s = p / 4;
    return Math.pow(2, -10 * t) * Math.sin(((t - s) * (2 * Math.PI)) / p) + 1;
  },

  /**
   * Elastic ease-in-out - wobbles at both ends.
   */
  easeInOutElastic: (t: number): number => {
    if (t === 0) return 0;
    if (t === 1) return 1;
    const p = 0.45;
    const s = p / 4;
    const t1 = t * 2;
    if (t1 < 1) {
      return -0.5 * Math.pow(2, 10 * (t1 - 1)) * Math.sin(((t1 - 1 - s) * (2 * Math.PI)) / p);
    }
    return Math.pow(2, -10 * (t1 - 1)) * Math.sin(((t1 - 1 - s) * (2 * Math.PI)) / p) * 0.5 + 1;
  },

  /**
   * Bounce ease-out - bounces at end like a ball dropping.
   */
  easeOutBounce: (t: number): number => {
    if (t < 1 / 2.75) {
      return 7.5625 * t * t;
    } else if (t < 2 / 2.75) {
      const t1 = t - 1.5 / 2.75;
      return 7.5625 * t1 * t1 + 0.75;
    } else if (t < 2.5 / 2.75) {
      const t1 = t - 2.25 / 2.75;
      return 7.5625 * t1 * t1 + 0.9375;
    } else {
      const t1 = t - 2.625 / 2.75;
      return 7.5625 * t1 * t1 + 0.984375;
    }
  },

  /**
   * Bounce ease-in - bounces at start.
   */
  easeInBounce: (t: number): number => 1 - Easing.easeOutBounce(1 - t),

  /**
   * Bounce ease-in-out - bounces at both ends.
   */
  easeInOutBounce: (t: number): number =>
    t < 0.5
      ? Easing.easeInBounce(t * 2) * 0.5
      : Easing.easeOutBounce(t * 2 - 1) * 0.5 + 0.5,

  /**
   * Step function - no interpolation, jumps at threshold.
   * Useful for discrete state changes.
   * @param threshold - Point at which the step occurs (default 0.5)
   */
  step: (threshold: number = 0.5): EasingFunction => (t: number): number =>
    t < threshold ? 0 : 1,

  /**
   * Smooth step - Hermite interpolation for very smooth transitions.
   */
  smoothStep: (t: number): number => t * t * (3 - 2 * t),

  /**
   * Smoother step - Ken Perlin's improved smooth step.
   */
  smootherStep: (t: number): number => t * t * t * (t * (t * 6 - 15) + 10),

  /**
   * Flash/pulse easing - goes to 1 and back to 0.
   * Useful for flash effects like branch misprediction.
   */
  flash: (t: number): number => {
    if (t < 0.5) {
      return Easing.easeOutQuad(t * 2);
    }
    return Easing.easeInQuad(1 - (t - 0.5) * 2);
  },

  /**
   * Create a custom bezier easing function.
   * Control points define the curve: P0=(0,0), P1=(x1,y1), P2=(x2,y2), P3=(1,1)
   */
  cubicBezier: (x1: number, y1: number, x2: number, y2: number): EasingFunction => {
    // Newton-Raphson iteration to find t for given x
    const sampleCurveX = (t: number): number => {
      return ((1 - 3 * x2 + 3 * x1) * t + (3 * x2 - 6 * x1)) * t * t + 3 * x1 * t;
    };

    const sampleCurveY = (t: number): number => {
      return ((1 - 3 * y2 + 3 * y1) * t + (3 * y2 - 6 * y1)) * t * t + 3 * y1 * t;
    };

    const sampleCurveDerivativeX = (t: number): number => {
      return (3 * (1 - 3 * x2 + 3 * x1) * t + 2 * (3 * x2 - 6 * x1)) * t + 3 * x1;
    };

    const solveCurveX = (x: number, epsilon: number = 1e-6): number => {
      let t = x;
      for (let i = 0; i < 8; i++) {
        const dx = sampleCurveX(t) - x;
        if (Math.abs(dx) < epsilon) return t;
        const derivative = sampleCurveDerivativeX(t);
        if (Math.abs(derivative) < epsilon) break;
        t = t - dx / derivative;
      }
      return t;
    };

    return (t: number): number => {
      if (t === 0 || t === 1) return t;
      return sampleCurveY(solveCurveX(t));
    };
  },
};

/**
 * Common easing presets as CSS cubic-bezier equivalents.
 */
export const EasingPresets = {
  /** CSS ease - cubic-bezier(0.25, 0.1, 0.25, 1) */
  ease: Easing.cubicBezier(0.25, 0.1, 0.25, 1),

  /** CSS ease-in - cubic-bezier(0.42, 0, 1, 1) */
  easeIn: Easing.cubicBezier(0.42, 0, 1, 1),

  /** CSS ease-out - cubic-bezier(0, 0, 0.58, 1) */
  easeOut: Easing.cubicBezier(0, 0, 0.58, 1),

  /** CSS ease-in-out - cubic-bezier(0.42, 0, 0.58, 1) */
  easeInOut: Easing.cubicBezier(0.42, 0, 0.58, 1),
};
