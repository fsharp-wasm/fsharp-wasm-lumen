namespace Lumen.App

open FSharp.Math
open FSharp.Wasm.Sim
open FSharp.Wasm.Frame
open FSharp.Graphics.Core
open FSharp.Graphics.Scene
open FSharp.Graphics.SceneDsl
open FSharp.Gui
open Lumen

/// What the court looks like.  The numbers are the old module's, so that the two can be put side by side.
module Look =

    /// A colour as the old module gave it: the parts from 0 to 1.
    let colour (r: float) (g: float) (b: float) (a: float) : Color =
        let part (x: float) : uint8 = uint8 (max 0.0 (min 255.0 (x * 255.0 + 0.5)))
        Color.rgba (part r) (part g) (part b) (part a)

    let wall = colour 0.078 0.090 0.059 1.0
    let panel = colour 0.098 0.114 0.075 1.0
    let cream = colour 0.96 0.92 0.82 1.0
    let muted = colour 0.70 0.68 0.58 1.0
    let amber = colour 0.90 0.75 0.40 1.0
    let ember = colour 0.86 0.62 0.29 1.0
    let none = Color.Transparent

    /// The page the court is drawn on: the court, and above it a band for the score.
    let stageWidth = Court.width
    let band = 56.0
    let stageHeight = Court.height + band

/// The names of the levels, five shapes that come round again.
module Names =
    let level (n: int) : string =
        match ((n - 1) % 5 + 5) % 5 with
        | 0 -> "Kindling"
        | 1 -> "Checker"
        | 2 -> "Cloister"
        | 3 -> "Diamond"
        | _ -> "Hearth"

module View =

    let private f (x: float) : float32 = float32 x
    let private colour = Look.colour

    let private block (x: float) (y: float) (w: float) (h: float) (c: Color) : Scene =
        rectangle { at (f x) (f y); size (f w) (f h); fill c }

    let private dot (x: float) (y: float) (r: float) (c: Color) : Scene =
        circle { at (f x) (f y); radius (f r); fill c }

    /// A line of text, left aligned at a point, or centred or right aligned in a box of `width` that starts at it.
    let private words (line: string) (px: float) (c: Color) (heavy: bool) (side: TextAlign) (x: float) (y: float) (width: float) : Scene =
        if heavy then text { content line; size (f px); color c; bold; align side; maxWidth (f width); at (f x) (f y) }
        else text { content line; size (f px); color c; align side; maxWidth (f width); at (f x) (f y) }

    let private centred (line: string) (px: float) (c: Color) (heavy: bool) (y: float) : Scene =
        words line px c heavy TextAlign.Center 0.0 y Court.width

    // ── the court ───────────────────────────────────────────────────────────

    let private brick (k: Brick) : Scene =
        let c =
            if k.Hp >= 3 then colour 0.82 0.35 0.23 1.0
            elif k.Hp = 2 then colour 0.90 0.63 0.24 1.0
            else colour 0.24 0.56 0.45 1.0
        let crack = if k.Hp < k.MaxHp then block (k.X + 4.0) (k.Y + k.H * 0.45) (k.W - 8.0) 2.0 (colour 0.08 0.07 0.05 0.45) else Scene.Empty
        Scene.group
            [ block (k.X + 1.5) (k.Y + 3.0) k.W k.H (colour 0.0 0.0 0.0 0.28)
              block k.X k.Y k.W k.H c
              block (k.X + 2.0) (k.Y + 2.0) (k.W - 4.0) 4.0 (colour 1.0 0.96 0.88 0.28)
              crack ]

    /// A spark: three colours, smaller as it fades.
    let private spark (p: Particle) : Scene =
        let a = if p.Max > 0.0 then p.Life / p.Max else 0.0
        let c =
            match p.Kind % 3 with
            | 0 -> colour 0.98 0.86 0.55 a
            | 1 -> colour 0.90 0.55 0.22 a
            | _ -> colour 0.55 0.82 0.68 a
        dot p.X p.Y (2.2 + a * 2.4) c

    let private paddle (p: Paddle) : Scene =
        let h = Court.paddleHeight
        let y = Court.paddleY
        Scene.group
            [ rectangle { at (f (p.Left + 2.0)) (f (y + 5.0)); size (f p.Width) (f h); radius (f (h / 2.0)); fill (colour 0.0 0.0 0.0 0.25) }
              rectangle { at (f p.Left) (f y); size (f p.Width) (f h); radius (f (h / 2.0)); fill (colour 0.86 0.62 0.29 1.0) }
              block (p.Left + 12.0) (y + 3.0) (p.Width - 24.0) 3.2 (colour 1.0 0.93 0.78 0.7) ]

    /// The ball: a glow that breathes, the ball, a gleam, and while it is in play the three places it was.
    let private ball (g: State) : Scene =
        let b = g.Ball
        let r = Court.ballRadius
        let pulse = 0.5 + 0.5 * sin (g.Time * 3.4)
        let trail =
            match g.Phase, g.Trail with
            | Playing, [ (x0, y0); (x1, y1); (x2, y2) ] ->
                [ dot x2 y2 (r * 0.55) (colour 0.90 0.64 0.24 0.18)
                  dot x1 y1 (r * 0.72) (colour 0.95 0.74 0.32 0.28)
                  dot x0 y0 (r * 0.86) (colour 1.0 0.84 0.48 0.4) ]
            | _ -> []
        let glow = r + 11.0 + pulse * 5.0
        let halo =
            circle { at (f b.X) (f b.Y); radius (f glow)
                     radial [| { Offset = 0.0f; Color = colour 0.90 0.62 0.22 (0.30 + pulse * 0.10) }
                               { Offset = 1.0f; Color = colour 0.90 0.62 0.22 0.0 } |] }
        Scene.group (trail @ [ halo; dot b.X b.Y r (colour 1.0 0.91 0.68 1.0); dot (b.X - 2.2) (b.Y - 2.6) 2.5 (colour 1.0 0.98 0.92 0.95) ])

    /// The court as the game is: the glass, the sparks, the paddle, the ball, the flash of a break, all moved by the shake.
    let private court (g: State) : Scene =
        let mag = g.Shake * 6.5
        let flash = if g.Flash > 0.0 then block 0.0 0.0 Court.width Court.height (colour 1.0 0.86 0.55 (g.Flash * 0.4)) else Scene.Empty
        Scene.translate (f (sin (g.Time * 53.0) * mag)) (f (cos (g.Time * 41.0) * mag * 0.6))
            (Scene.group
                [ block 10.0 10.0 460.0 780.0 Look.panel
                  block 10.0 10.0 460.0 2.0 (colour 0.90 0.75 0.40 0.35)
                  block 18.0 786.0 444.0 2.0 (colour 0.82 0.35 0.23 0.45)
                  Scene.group (g.Bricks |> Array.map brick |> Array.toList)
                  Scene.group (g.Sparks |> List.map spark)
                  paddle g.Paddle
                  ball g
                  flash ])

    // ── the band above it ───────────────────────────────────────────────────

    let private number (n: int) : string = Format.count (int64 n)

    /// A life is a lit lantern or a dark one.
    let private life (lit: bool) (x: float) (y: float) : Scene =
        if lit then Scene.group [ dot x y 8.0 (colour 0.90 0.62 0.22 0.22); dot x y 4.5 (colour 1.0 0.84 0.48 1.0) ]
        else dot x y 4.5 (colour 0.70 0.68 0.58 0.22)

    let private hud (g: State) : Scene =
        let combo = Sim.combo g
        let lit i = g.Phase <> Title && i < g.Lives
        Scene.group
            [ words "SCORE" 11.0 Look.muted false TextAlign.Left 18.0 8.0 120.0
              words (number g.Score) 26.0 Look.cream true TextAlign.Left 18.0 20.0 160.0
              (if combo > 1 then words ("×" + string combo) 20.0 Look.amber true TextAlign.Left 170.0 26.0 60.0 else Scene.Empty)
              words ("Level " + string (max 1 g.Level)) 14.0 Look.cream true TextAlign.Center 190.0 14.0 100.0
              words (Names.level g.Level) 12.0 Look.muted false TextAlign.Center 190.0 32.0 100.0
              words "BEST" 11.0 Look.muted false TextAlign.Right 342.0 8.0 120.0
              words (number g.Best) 20.0 Look.cream true TextAlign.Right 302.0 20.0 160.0
              life (lit 0) 396.0 50.0
              life (lit 1) 424.0 50.0
              life (lit 2) 452.0 50.0 ]

    // ── what the game says between the plays ────────────────────────────────

    /// A card in the middle of the court, with a button that serves: the button is a drawing, the whole court is what a press serves from.
    let private card (heading: string) (line: string) (extra: string) (label: string) : Scene =
        Scene.group
            [ block 0.0 0.0 Court.width Court.height (colour 0.0 0.0 0.0 0.38)
              rectangle { at 60 250; size 360 270; radius 14; fill (colour 0.10 0.12 0.07 0.96); stroke (colour 0.90 0.75 0.40 0.35) 1 }
              centred heading 56.0 Look.amber true 272.0
              centred line 16.0 Look.cream false 352.0
              centred extra 13.0 Look.muted false 380.0
              Scene.semantic (Semantics.create "serve" Role.Button label)
                  (Scene.group
                      [ rectangle { at 165 420; size 150 46; radius 23; fill Look.amber }
                        centred label 18.0 (colour 0.10 0.12 0.07 1.0) true 432.0 ])
              centred "Space, Enter, click or tap" 12.0 Look.muted false 484.0 ]

    let private overlay (g: State) : Scene =
        match g.Phase with
        | Title -> card "Lumen" "Keep the lantern aloft. Clear the glass." ("Best " + number g.Best) "Serve"
        | Over -> card "Out" ("Score " + number g.Score) ("Best " + number g.Best) "Serve again"
        | Ready ->
            let breathe = 0.65 + 0.35 * sin (g.Time * 4.0)
            Scene.opacity (f breathe) (centred "Click, tap, or press space to serve" 14.0 Look.cream false 680.0)
        | Cleared -> Scene.group [ centred "Cleared" 52.0 Look.amber true 330.0; centred ("+" + number (400 * g.Level)) 18.0 Look.cream false 396.0 ]
        | Playing | Lost -> Scene.Empty

    // ── the stage ───────────────────────────────────────────────────────────

    /// The court is the whole of what a pointer or a key means, wherever the pointer is: a handler under an invisible sheet that is larger than any window.
    let private catcher (ui: Ui<Msg>) (content: Scene) : Scene =
        let handle (e: InputEvent) : bool =
            match e with
            | PointerMove p | PointerDown(p, 0) -> ui.Send(PointerAt (float p.X)); true
            | PointerUp(p, 0) -> ui.Send(Lift (float p.X)); true
            | KeyDown k when Keys.left k || Keys.right k || Keys.serve k -> ui.Send(Key(true, k)); true
            | KeyUp k when Keys.left k || Keys.right k || Keys.serve k -> ui.Send(Key(false, k)); true
            | _ -> false
        Scene.reactive handle (Scene.group [ block -4000.0 -4000.0 9000.0 9000.0 Look.none; content ])

    /// The scene for a window of `size`: the stage is scaled to fit and centred, the rest is the colour of the wall.
    let view (ui: Ui<Msg>) (size: Vec2) (m: Model) : Scene =
        let g = m.Game
        let s = min (float size.X / Look.stageWidth) (float size.Y / Look.stageHeight)
        let ox = (float size.X - Look.stageWidth * s) / 2.0
        let oy = (float size.Y - Look.stageHeight * s) / 2.0
        let stage =
            Scene.group
                [ hud g
                  Scene.translate 0.0f (f Look.band) (Scene.group [ court g; overlay g ]) ]
        Scene.group
            [ block 0.0 0.0 (float size.X) (float size.Y) Look.wall
              Scene.translate (f ox) (f oy)
                  (Scene.scale (f s) (f s)
                      (Scene.semantic (Semantics.create "lumen" Role.Region "Lumen, a breakout game") (catcher ui stage))) ]
