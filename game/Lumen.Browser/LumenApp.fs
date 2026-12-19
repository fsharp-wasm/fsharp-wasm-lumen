/// The module that becomes LumenApp.wasm: the exports are what runtime/gfx.js (`mount`) calls, plus the numbers and places that the page's tests read (a canvas has no DOM to read).
///   start()                         bind the canvas
///   onResize(w, h, ratio)           CSS size of the canvas and the device pixel ratio
///   onPointer(kind, x, y, button)   kind 0 down, 1 up, 2 move, 3 leave
///   onWheel(dx, dy)                 0: the wheel is the page's
///   onKey(kind)                     kind 0 down, 1 up; the key name is fetched with Gfx.pendingKey; 1 when the game took the key, 0 when it is the browser's (Tab, Escape)
///   onBlur()                        the canvas lost the focus: nothing is held any more
///   frame(nowMs)                    step the game for the time that has passed, play what it said, build, resolve, draw
/// The page is told, with `Gfx.announce "phase" now before`, whenever the phase of the game changes.
module Lumen.Browser.LumenApp

open FSharp.Math
open FSharp.Graphics.Core
open FSharp.Graphics.Scene
open FSharp.Graphics.Canvas
open FSharp.Gui
open Browser
open Lumen
open Lumen.App

/// Where the best score is kept: the key the old page used, so that a player's best is the same in the new one.
let private bestKey = "lumen-best"

/// What the page's sound is for what the game said: the tones the old page played, by name instead of by number.
let private sound (cue: Cue) : Audio.Tone =
    match cue with
    | PaddleHit -> Audio.Tone.glide Audio.Triangle 196.0 180.0 0.06 0.07
    | BrickHit -> Audio.Tone.steady Audio.Sine 640.0 0.05 0.07
    | BrickBreak -> Audio.Tone.glide Audio.Triangle 880.0 420.0 0.12 0.07
    | WallHit -> Audio.Tone.steady Audio.Sine 128.0 0.035 0.035
    | Launch -> Audio.Tone.glide Audio.Sine 349.0 698.0 0.16 0.07
    | BallLost -> Audio.Tone.glide Audio.Triangle 247.0 82.0 0.32 0.07
    | LevelCleared -> Audio.Tone.glide Audio.Sine 523.0 784.0 0.24 0.07
    | GameOver -> Audio.Tone.glide Audio.Triangle 174.0 65.0 0.48 0.07

let private readBest () : int =
    let v = Storage.Local.get bestKey
    if isNull v then 0
    else
        match System.Int32.TryParse v with
        | true, n when n > 0 -> n
        | _ -> 0

/// All mutable state of the page, in one object (a module-level `let mutable` is a wasm global; this keeps it together).
type Page() =
    let text = CanvasTextEngine() :> ITextEngine
    let canvas = CanvasHost text
    let seed = uint32 (int64 (Timing.now ()))
    let host = App.start text (readBest ()) seed Gfx.now
    let mutable saved = host.Model.Game.Best
    let mutable phase = -1

    member _.Host = host
    member _.Resize(w: float32, h: float32, r: float32) = canvas.Resize(w, h, r)
    member _.Input(evt: InputEvent) : bool = canvas.Input evt
    member _.Size = Vec2.create canvas.Width canvas.Height

    member _.Frame(nowMs: float) =
        host.Dispatch(Tick nowMs)
        let m = host.Model
        Audio.playAll (List.map sound m.Heard)
        // the best is kept when it grows, so that a page that is closed in the middle of a game keeps it
        if m.Game.Best > saved then
            saved <- m.Game.Best
            Storage.Local.set bestKey (string saved)
        let now = Phase.index m.Game.Phase
        if now <> phase then
            Gfx.announce "phase" (string now) (string phase)
            phase <- now
        // the game moves every frame, so every frame is drawn
        canvas.Frame(nowMs, true, 0.0f, fun time size -> host.Build(time, size))

    /// The centre of an element of the scene, as it is drawn now: where a test clicks.
    member this.Probe(id: string) : Vec2 option =
        let scene = host.Build(0.0f, this.Size)
        SemanticTree.collect (Resolve.resolve text 10000.0f scene)
        |> Array.tryFind (fun n -> n.Info.Id = id && n.Visible)
        |> Option.map (fun n -> Vec2.create (n.Bounds.X + n.Bounds.W * 0.5f) (n.Bounds.Y + n.Bounds.H * 0.5f))

let private page = Page()

[<CompiledName("start")>]
let start () : unit = Gfx.init "court"

[<CompiledName("onResize")>]
let onResize (w: float) (h: float) (ratio: float) : unit = page.Resize(float32 w, float32 h, float32 ratio)

[<CompiledName("onPointer")>]
let onPointer (kind: int) (x: float) (y: float) (button: int) : unit =
    let p = Vec2.create (float32 x) (float32 y)
    let evt =
        match kind with
        | 0 -> PointerDown(p, button)
        | 1 -> PointerUp(p, button)
        | 2 -> PointerMove p
        | _ -> PointerLeave p
    page.Input evt |> ignore

[<CompiledName("onWheel")>]
let onWheel (_dx: float) (_dy: float) : int = 0

[<CompiledName("onKey")>]
let onKey (kind: int) : int =
    let key = Gfx.pendingKey ()
    if page.Input(if kind = 0 then KeyDown key else KeyUp key) then 1 else 0

[<CompiledName("onBlur")>]
let onBlur () : unit = page.Host.Dispatch Blur

[<CompiledName("frame")>]
let frame (nowMs: float) : unit = page.Frame nowMs

// ── what the page and its tests read ───────────────────────────────────────

let private game () : State = page.Host.Model.Game

/// The phase of the game: 0 the title, 1 waiting for a serve, 2 playing, 3 a ball was lost, 4 the court is cleared, 5 out.
[<CompiledName("phase")>]
let phase () : int = Phase.index (game ()).Phase

[<CompiledName("score")>]
let score () : int = (game ()).Score

[<CompiledName("best")>]
let best () : int = (game ()).Best

[<CompiledName("lives")>]
let lives () : int = (game ()).Lives

[<CompiledName("level")>]
let level () : int = (game ()).Level

[<CompiledName("bricks")>]
let bricks () : int = (game ()).Bricks.Length

[<CompiledName("combo")>]
let combo () : int = Sim.combo (game ())

[<CompiledName("paddleX")>]
let paddleX () : float = (game ()).Paddle.Left

[<CompiledName("ballX")>]
let ballX () : float = (game ()).Ball.X

[<CompiledName("ballY")>]
let ballY () : float = (game ()).Ball.Y

/// The state of the game as a number (see `Sim.digest`), and whether the recording of the run gives the game that is on the screen: 1 when it does or no run has begun, 0 when it does not.
[<CompiledName("digest")>]
let digest () : int = Sim.digest (game ())

[<CompiledName("replayOk")>]
let replayOk () : int = if Model.replaysTrue page.Host.Model then 1 else 0

/// How many steps the run in progress has taken (0 before the first serve).
[<CompiledName("runSteps")>]
let runSteps () : int = match page.Host.Model.Run with ValueSome r -> r.Steps | ValueNone -> 0

/// What the last message cost, in milliseconds (the step of the game and nothing else: drawing is not in it).
[<CompiledName("updateMs")>]
let updateMs () : float = page.Host.LastUpdateMs

/// Where an element of the scene is (see `Page.Probe`): the x and the y of its centre in canvas pixels, -1 when there is no such element.  The ids are `serve` (the button of the card).
[<CompiledName("serveX")>]
let serveX () : float = match page.Probe "serve" with Some p -> float p.X | None -> -1.0

[<CompiledName("serveY")>]
let serveY () : float = match page.Probe "serve" with Some p -> float p.Y | None -> -1.0

/// How many tones the game asked for, and how many sounded (see `Browser.Audio`).
[<CompiledName("tonesAsked")>]
let tonesAsked () : int = Audio.asked ()

[<CompiledName("tonesSounded")>]
let tonesSounded () : int = Audio.sounded ()
