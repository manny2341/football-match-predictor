import {Audio} from "@remotion/media";
import {
  AbsoluteFill,
  Composition,
  Easing,
  Img,
  interpolate,
  Series,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

const COLORS = {
  green: "#35d07f",
  ink: "#070a0d",
  panel: "rgba(8, 14, 18, 0.82)",
  text: "#f6fbf8",
  muted: "#aab8b1",
  line: "rgba(255,255,255,0.14)",
};

const VOICEOVER_PLAYBACK_RATE = 0.9;
const TOTAL_FRAMES = 1006;

const sceneDurations = {
  hook: 132,
  picks: 198,
  predictor: 181,
  accumulator: 181,
  record: 181,
  close: 133,
};

type SceneShellProps = {
  background: string;
  children: React.ReactNode;
  duration: number;
  label: string;
};

const SceneShell: React.FC<SceneShellProps> = ({
  background,
  children,
  duration,
  label,
}) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(
    frame,
    [0, 9, duration - 10, duration - 1],
    [0, 1, 1, 0],
    {extrapolateLeft: "clamp", extrapolateRight: "clamp"},
  );
  const scale = interpolate(frame, [0, duration], [1.08, 1.16], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.inOut(Easing.quad),
  });
  const drift = interpolate(frame, [0, duration], [-18, 18], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{backgroundColor: COLORS.ink, opacity}}>
      <Img
        src={staticFile(background)}
        style={{
          position: "absolute",
          inset: -60,
          width: "calc(100% + 120px)",
          height: "calc(100% + 120px)",
          objectFit: "cover",
          objectPosition: "center",
          transform: `translateX(${drift}px) scale(${scale})`,
          filter: "saturate(0.85) contrast(1.08)",
        }}
      />
      <AbsoluteFill
        style={{
          background:
            "linear-gradient(180deg, rgba(3,7,9,.42) 0%, rgba(3,7,9,.72) 40%, rgba(3,7,9,.97) 100%)",
        }}
      />
      <AbsoluteFill
        style={{
          background:
            "radial-gradient(circle at 50% 34%, rgba(53,208,127,.18), transparent 43%)",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 86,
          left: 80,
          right: 80,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          zIndex: 4,
        }}
      >
        <Img
          src={staticFile("assets/bankerai-logo.png")}
          style={{width: 250, height: "auto", objectFit: "contain"}}
        />
        <div
          style={{
            border: `1px solid ${COLORS.line}`,
            background: "rgba(7,10,13,.65)",
            borderRadius: 999,
            padding: "13px 22px",
            color: COLORS.text,
            fontSize: 24,
            fontWeight: 700,
            letterSpacing: "0.05em",
            textTransform: "uppercase",
          }}
        >
          {label}
        </div>
      </div>
      {children}
    </AbsoluteFill>
  );
};

const Rise: React.FC<{
  children: React.ReactNode;
  delay?: number;
  distance?: number;
  style?: React.CSSProperties;
}> = ({children, delay = 0, distance = 55, style}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const progress = spring({
    frame: frame - delay,
    fps,
    config: {damping: 18, mass: 0.8, stiffness: 110},
  });
  return (
    <div
      style={{
        opacity: progress,
        transform: `translateY(${(1 - progress) * distance}px)`,
        ...style,
      }}
    >
      {children}
    </div>
  );
};

const Caption: React.FC<{children: React.ReactNode}> = ({children}) => (
  <div
    style={{
      position: "absolute",
      left: 80,
      right: 80,
      bottom: 116,
      display: "flex",
      justifyContent: "center",
      zIndex: 10,
    }}
  >
    <div
      style={{
        maxWidth: 900,
        borderRadius: 26,
        padding: "18px 28px",
        background: "rgba(0,0,0,.78)",
        border: `1px solid ${COLORS.line}`,
        color: COLORS.text,
        fontSize: 35,
        fontWeight: 700,
        lineHeight: 1.22,
        textAlign: "center",
        boxShadow: "0 16px 50px rgba(0,0,0,.36)",
      }}
    >
      {children}
    </div>
  </div>
);

const Eyebrow: React.FC<{children: React.ReactNode}> = ({children}) => (
  <div
    style={{
      color: COLORS.green,
      fontSize: 28,
      fontWeight: 800,
      letterSpacing: "0.1em",
      textTransform: "uppercase",
      marginBottom: 24,
    }}
  >
    {children}
  </div>
);

const Headline: React.FC<{children: React.ReactNode; size?: number}> = ({
  children,
  size = 92,
}) => (
  <div
    style={{
      color: COLORS.text,
      fontSize: size,
      fontWeight: 900,
      lineHeight: 0.98,
      letterSpacing: "-0.045em",
      textWrap: "balance",
    }}
  >
    {children}
  </div>
);

const ProductCard: React.FC<{
  title: string;
  subtitle: string;
  children: React.ReactNode;
}> = ({title, subtitle, children}) => (
  <div
    style={{
      marginTop: 54,
      borderRadius: 42,
      border: `1px solid ${COLORS.line}`,
      background: COLORS.panel,
      padding: 36,
      boxShadow: "0 26px 80px rgba(0,0,0,.48)",
      backdropFilter: "blur(18px)",
    }}
  >
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "flex-start",
        gap: 20,
        marginBottom: 30,
      }}
    >
      <div>
        <div style={{fontSize: 31, fontWeight: 850, color: COLORS.text}}>{title}</div>
        <div style={{fontSize: 24, color: COLORS.muted, marginTop: 6}}>{subtitle}</div>
      </div>
      <div
        style={{
          borderRadius: 999,
          padding: "10px 16px",
          background: "rgba(53,208,127,.13)",
          border: "1px solid rgba(53,208,127,.38)",
          color: COLORS.green,
          fontSize: 20,
          fontWeight: 800,
        }}
      >
        LIVE MODEL
      </div>
    </div>
    {children}
  </div>
);

const HookScene: React.FC = () => {
  const frame = useCurrentFrame();
  const pulse = interpolate(frame, [0, 30, 60, 90, 119], [0.3, 1, 0.45, 1, 0.35], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <SceneShell background="assets/predict-stadium.webp" duration={sceneDurations.hook} label="Football, explained">
      <div style={{position: "absolute", top: 420, left: 80, right: 80}}>
        <Rise>
          <Eyebrow>Before kick-off</Eyebrow>
          <Headline size={112}>Stop guessing.</Headline>
        </Rise>
        <Rise delay={18}>
          <div
            style={{
              marginTop: 20,
              color: COLORS.green,
              fontSize: 112,
              fontWeight: 900,
              lineHeight: 0.98,
              letterSpacing: "-0.045em",
              textShadow: `0 0 ${36 * pulse}px rgba(53,208,127,.52)`,
            }}
          >
            Check the numbers.
          </div>
        </Rise>
        <Rise delay={38}>
          <div style={{marginTop: 48, fontSize: 34, lineHeight: 1.4, color: COLORS.muted, maxWidth: 820}}>
            Clear probabilities. Fair odds. A public record you can inspect.
          </div>
        </Rise>
      </div>
      <Caption>Don't just follow a tip. Understand the match first.</Caption>
    </SceneShell>
  );
};

const PicksScene: React.FC = () => {
  const items = [
    ["Full-time result", "Home win", "68%", "1.47"],
    ["Both teams to score", "No", "61%", "1.64"],
    ["Over / Under", "Under 3.5", "74%", "1.35"],
  ];
  return (
    <SceneShell background="assets/picks-stadium.webp" duration={sceneDurations.picks} label="AI Picks">
      <div style={{position: "absolute", top: 280, left: 80, right: 80}}>
        <Rise>
          <Eyebrow>One accountable slate</Eyebrow>
          <Headline>See the model&apos;s view.</Headline>
        </Rise>
        <Rise delay={18}>
          <ProductCard title="Rangers v City" subtitle="Today · 19:45 WAT">
            <div style={{display: "grid", gap: 18}}>
              {items.map(([market, selection, confidence, odds], index) => (
                <Rise key={market} delay={30 + index * 11} distance={28}>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1.25fr 1fr auto",
                      alignItems: "center",
                      gap: 18,
                      borderRadius: 24,
                      border: `1px solid ${COLORS.line}`,
                      background: index === 0 ? "rgba(53,208,127,.11)" : "rgba(0,0,0,.24)",
                      padding: "24px 25px",
                    }}
                  >
                    <div>
                      <div style={{fontSize: 20, color: COLORS.muted, textTransform: "uppercase"}}>{market}</div>
                      <div style={{fontSize: 29, color: COLORS.text, fontWeight: 780, marginTop: 6}}>{selection}</div>
                    </div>
                    <div>
                      <div style={{fontSize: 20, color: COLORS.muted}}>Confidence</div>
                      <div style={{fontSize: 36, color: COLORS.green, fontWeight: 900}}>{confidence}</div>
                    </div>
                    <div style={{textAlign: "right"}}>
                      <div style={{fontSize: 20, color: COLORS.muted}}>Fair odds</div>
                      <div style={{fontSize: 32, color: COLORS.text, fontWeight: 850}}>{odds}</div>
                    </div>
                  </div>
                </Rise>
              ))}
            </div>
          </ProductCard>
        </Rise>
      </div>
      <Caption>BankerAI shows you AI picks, match probabilities, and model fair odds before kick-off.</Caption>
    </SceneShell>
  );
};

const PredictorScene: React.FC = () => {
  const frame = useCurrentFrame();
  const values = [
    ["Croatia", interpolate(frame, [26, 90], [0, 36], {extrapolateLeft: "clamp", extrapolateRight: "clamp"}), "#35d07f"],
    ["Draw", interpolate(frame, [34, 98], [0, 28], {extrapolateLeft: "clamp", extrapolateRight: "clamp"}), "#94a39b"],
    ["Spain", interpolate(frame, [42, 106], [0, 36], {extrapolateLeft: "clamp", extrapolateRight: "clamp"}), "#60a5fa"],
  ];
  return (
    <SceneShell background="assets/predict-stadium.webp" duration={sceneDurations.predictor} label="Match Predictor">
      <div style={{position: "absolute", top: 300, left: 80, right: 80}}>
        <Rise>
          <Eyebrow>Your fixture. Your decision.</Eyebrow>
          <Headline>Analyse the exact game.</Headline>
        </Rise>
        <Rise delay={22}>
          <ProductCard title="Croatia v Spain" subtitle="International · 19:45 WAT">
            <div style={{display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16}}>
              {values.map(([name, value, color]) => (
                <div key={String(name)} style={{borderRadius: 24, border: `1px solid ${COLORS.line}`, background: "rgba(0,0,0,.26)", padding: "28px 18px", textAlign: "center"}}>
                  <div style={{fontSize: 24, color: COLORS.muted}}>{String(name)}</div>
                  <div style={{fontSize: 56, fontWeight: 900, color: String(color), marginTop: 16}}>{Math.round(Number(value))}%</div>
                </div>
              ))}
            </div>
            <div style={{marginTop: 24, display: "flex", justifyContent: "space-between", borderTop: `1px solid ${COLORS.line}`, paddingTop: 24, color: COLORS.muted, fontSize: 23}}>
              <span>Model fair odds</span>
              <span style={{color: COLORS.text, fontWeight: 800}}>2.78 · 3.57 · 2.78</span>
            </div>
          </ProductCard>
        </Rise>
      </div>
      <Caption>Want to decide for yourself? Open Match Predictor and study the exact fixture.</Caption>
    </SceneShell>
  );
};

const AccumulatorScene: React.FC = () => {
  const frame = useCurrentFrame();
  const chance = Math.round(interpolate(frame, [30, 100], [0, 31], {extrapolateLeft: "clamp", extrapolateRight: "clamp"}));
  return (
    <SceneShell background="assets/accumulator-stadium.webp" duration={sceneDurations.accumulator} label="Accumulator">
      <div style={{position: "absolute", top: 310, left: 80, right: 80}}>
        <Rise>
          <Eyebrow>See the combined risk</Eyebrow>
          <Headline>Build with your eyes open.</Headline>
        </Rise>
        <Rise delay={20}>
          <ProductCard title="Your accumulator" subtitle="3 selections · balanced">
            <div style={{display: "grid", gap: 15}}>
              {["City to win", "Over 1.5 goals", "BTTS — No"].map((selection, index) => (
                <Rise key={selection} delay={31 + index * 10} distance={22}>
                  <div style={{display: "flex", justifyContent: "space-between", alignItems: "center", padding: "20px 24px", borderRadius: 20, background: "rgba(0,0,0,.25)", border: `1px solid ${COLORS.line}`, color: COLORS.text, fontSize: 27, fontWeight: 760}}>
                    <span>{selection}</span>
                    <span style={{color: COLORS.green}}>✓</span>
                  </div>
                </Rise>
              ))}
            </div>
            <div style={{marginTop: 24, display: "flex", justifyContent: "space-between", alignItems: "center", borderRadius: 24, padding: "24px 26px", background: "rgba(53,208,127,.12)", border: "1px solid rgba(53,208,127,.4)"}}>
              <span style={{fontSize: 23, color: COLORS.muted}}>Correlation-aware hit chance</span>
              <span style={{fontSize: 48, color: COLORS.green, fontWeight: 900}}>{chance}%</span>
            </div>
          </ProductCard>
        </Rise>
      </div>
      <Caption>Choose the selections you trust and build your own accumulator.</Caption>
    </SceneShell>
  );
};

const RecordScene: React.FC = () => {
  const rows = [
    ["Rovers v United", "Home win", "Won", COLORS.green],
    ["Athletic v City", "BTTS — Yes", "Lost", "#ff6b72"],
    ["Town v Albion", "Under 3.5", "Won", COLORS.green],
  ];
  return (
    <SceneShell background="assets/tracker-stadium.webp" duration={sceneDurations.record} label="Track Record">
      <div style={{position: "absolute", top: 290, left: 80, right: 80}}>
        <Rise>
          <Eyebrow>Nothing hidden</Eyebrow>
          <Headline>Wins and losses. Public.</Headline>
        </Rise>
        <Rise delay={20}>
          <ProductCard title="Settled picks" subtitle="Published before kick-off">
            <div style={{display: "grid", gap: 16}}>
              {rows.map(([match, pick, result, color], index) => (
                <Rise key={match} delay={34 + index * 11} distance={24}>
                  <div style={{display: "grid", gridTemplateColumns: "1.15fr .95fr auto", gap: 16, alignItems: "center", borderRadius: 21, border: `1px solid ${COLORS.line}`, background: "rgba(0,0,0,.26)", padding: "22px 23px"}}>
                    <div style={{fontSize: 25, color: COLORS.text, fontWeight: 760}}>{match}</div>
                    <div style={{fontSize: 22, color: COLORS.muted}}>{pick}</div>
                    <div style={{color, fontSize: 23, fontWeight: 850, textTransform: "uppercase"}}>{result}</div>
                  </div>
                </Rise>
              ))}
            </div>
          </ProductCard>
        </Rise>
        <Rise delay={75}>
          <div style={{marginTop: 34, fontSize: 27, lineHeight: 1.4, color: COLORS.muted, textAlign: "center"}}>
            BankerAI does not take bets, hold stakes, or settle wagers.
          </div>
        </Rise>
      </div>
      <Caption>Every settled win and loss stays visible on the public Track Record.</Caption>
    </SceneShell>
  );
};

const CloseScene: React.FC = () => {
  const frame = useCurrentFrame();
  const glow = interpolate(frame, [0, 34, 80, 119], [0.18, 0.65, 0.4, 0.7], {extrapolateLeft: "clamp", extrapolateRight: "clamp"});
  return (
    <SceneShell background="assets/predict-stadium.webp" duration={sceneDurations.close} label="bankerai.ng">
      <div style={{position: "absolute", top: 430, left: 80, right: 80, textAlign: "center"}}>
        <Rise>
          <div style={{fontSize: 37, color: COLORS.muted, fontWeight: 700}}>Better information for the match ahead.</div>
        </Rise>
        <Rise delay={12}>
          <div style={{marginTop: 42, color: COLORS.text, fontSize: 99, lineHeight: 1.02, fontWeight: 900, letterSpacing: "-0.05em"}}>The numbers inform.</div>
        </Rise>
        <Rise delay={27}>
          <div style={{marginTop: 18, color: COLORS.green, fontSize: 99, lineHeight: 1.02, fontWeight: 900, letterSpacing: "-0.05em", textShadow: `0 0 ${54 * glow}px rgba(53,208,127,.58)`}}>You make the call.</div>
        </Rise>
        <Rise delay={44}>
          <div style={{margin: "64px auto 0", maxWidth: 720, padding: "27px 34px", borderRadius: 24, background: COLORS.green, color: "#04120b", fontSize: 42, fontWeight: 900, boxShadow: `0 0 ${60 * glow}px rgba(53,208,127,.52)`}}>Visit bankerai.ng</div>
        </Rise>
        <Rise delay={62}>
          <div style={{marginTop: 42, color: COLORS.muted, fontSize: 24, lineHeight: 1.45}}>Informational predictions, not guarantees. 18+ only.</div>
        </Rise>
      </div>
      <Caption>Better information. Your decision. BankerAI.</Caption>
    </SceneShell>
  );
};

export const BankerAIAd: React.FC = () => (
  <AbsoluteFill style={{backgroundColor: COLORS.ink, fontFamily: "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"}}>
    <Series>
      <Series.Sequence name="Hook" durationInFrames={sceneDurations.hook} premountFor={30}><HookScene /></Series.Sequence>
      <Series.Sequence name="AI Picks" durationInFrames={sceneDurations.picks} premountFor={30}><PicksScene /></Series.Sequence>
      <Series.Sequence name="Match Predictor" durationInFrames={sceneDurations.predictor} premountFor={30}><PredictorScene /></Series.Sequence>
      <Series.Sequence name="Accumulator" durationInFrames={sceneDurations.accumulator} premountFor={30}><AccumulatorScene /></Series.Sequence>
      <Series.Sequence name="Track Record" durationInFrames={sceneDurations.record} premountFor={30}><RecordScene /></Series.Sequence>
      <Series.Sequence name="Close" durationInFrames={sceneDurations.close} premountFor={30}><CloseScene /></Series.Sequence>
    </Series>
    <Audio
      src={staticFile("audio/bankerai-voiceover-story.mp3")}
      volume={1}
      playbackRate={VOICEOVER_PLAYBACK_RATE}
    />
  </AbsoluteFill>
);

export const MyComposition: React.FC = () => (
  <Composition id="BankerAI-Vertical-Ad" component={BankerAIAd} durationInFrames={TOTAL_FRAMES} fps={30} width={1080} height={1920} />
);
