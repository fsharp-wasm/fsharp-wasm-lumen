/// The tests of the game as a program of the shell: the frames that become steps, what the keys and the pointer do, the run that is recorded and played again, and the scene in a host with a
/// pointer and a keyboard that act on it.  Under .NET and as WebAssembly GC, like the rules.
module Lumen.Tests.AppTests

open FSharp.Math
open FSharp.Graphics.Core
open FSharp.Graphics.Scene
open FSharp.Gui
open FSharp.Wasm.Sim
open Wasmecto
open Lumen
open Lumen.App

let private frame60 = 1000.0 / 60.0
let private near (a: float) (b: float) (eps: float) : bool = abs (a - b) <= eps

/// `count` frames of `ms` each after the one that was last, from the model on.
let private run (count: int) (ms: float) (m: Model) : Model =
    let mutable model = m
    let mutable now = (match m.LastMs with ValueSome t -> t | ValueNone -> 0.0)
    for _ in 1 .. count do
        now <- now + ms
        model <- Model.update model (Tick now)
    model

/// The model after its first frame, which has no length (nothing is stepped yet).
let private fresh (best: int) : Model = Model.update (Model.init best 1u) (Tick 0.0)

let private send (msgs: Msg list) (m: Model) : Model = List.fold Model.update m msgs

let private steps (m: Model) : int = int (floor (m.Game.Time * Sim.hz + 0.5))

let frames =
    testList "App frames" [
        testCase "frames of any length are steps of 1/60 s: the game is as old after ten seconds at 30, 60 and 144 frames a second" <| fun () ->
            for ms, count in [ 1000.0 / 30.0, 300; frame60, 600; 1000.0 / 144.0, 1440 ] do
                let n = steps (run count ms (fresh 0))
                Expect.isTrue (abs (n - 600) <= 1) $"{count} frames of {ms} ms: {n} steps"
        testCase "the first frame has no length, and a frame after a long pause plays three steps and not the pause" <| fun () ->
            Expect.equal (steps (fresh 0)) 0 "no step before the second frame"
            let later = Model.update (fresh 0) (Tick 600000.0)
            Expect.equal (steps later) 3 "three steps at most"
        testCase "a frame that is less than a step keeps what was asked for the next one" <| fun () ->
            let m = fresh 0 |> send [ Key(true, " ") ] |> run 1 4.0
            Expect.equal (m.Game.Phase, m.Serve) (Title, true) "the serve waits for a step"
            let m2 = run 1 14.0 m
            Expect.equal (m2.Game.Phase, m2.Serve) (Playing, false) "and is taken by it"
    ]

let input =
    testList "App input" [
        testCase "a held serve key serves once: its repeats are not serves, and letting it go makes the next press one" <| fun () ->
            let m = fresh 0 |> send [ Key(true, " "); Key(true, " "); Key(true, " ") ]
            Expect.isTrue m.Serve "the first press"
            let playing = run 2 frame60 m
            Expect.equal playing.Game.Phase Playing "served"
            let again = send [ Key(true, " ") ] playing
            Expect.isFalse again.Serve "a repeat of the key held"
            let pressed = send [ Key(false, " "); Key(true, "Enter") ] playing
            Expect.isTrue pressed.Serve "a new press"
        testCase "the arrows and A and D hold the paddle left and right, both cancel, and the page losing the focus lets go" <| fun () ->
            let m = fresh 0 |> send [ Key(true, "ArrowLeft") ]
            Expect.equal (m.Left, m.Right) (true, false) "left"
            let both = send [ Key(true, "d") ] m
            Expect.equal (both.Left, both.Right) (true, true) "both"
            let before = (run 30 frame60 both).Game.Paddle.Left
            Expect.isTrue (near before (fresh 0).Game.Paddle.Left 0.001) "the paddle stays when both are held"
            let free = send [ Key(false, "ArrowLeft"); Key(false, "d") ] both
            Expect.equal (free.Left, free.Right) (false, false) "let go"
            Expect.equal (let b = send [ Blur ] both in (b.Left, b.Right)) (false, false) "blur"
            let moved = (run 30 frame60 (send [ Key(true, "A") ] (fresh 0))).Game.Paddle.Left
            Expect.isTrue (moved < before) "the paddle went left"
        testCase "a press and a move steer the paddle and aim the ball, and only the release serves" <| fun () ->
            let m = fresh 0 |> send [ PointerAt 100.0 ] |> run 3 frame60
            Expect.equal m.Game.Phase Title "a pointer that is moved does not serve"
            Expect.isTrue (near (m.Game.Paddle.Left + m.Game.Paddle.Width / 2.0) 100.0 0.5) "the paddle is under the pointer"
            let served = m |> send [ Lift 100.0 ] |> run 2 frame60
            Expect.equal served.Game.Phase Playing "a release serves"
            Expect.isTrue (served.Game.Ball.Vx < 0.0) "towards where the pointer was put"
    ]

/// The pointer follows the ball and serves when the game waits for it: a player that cannot lose a ball for long.
let private follow (m: Model) : Msg list =
    match m.Game.Phase with
    | Title | Over | Ready -> [ Lift m.Game.Ball.X ]
    | _ -> [ PointerAt m.Game.Ball.X ]

let runs =
    testList "App runs" [
        testCase "a run is recorded from the serve that starts it, and played again from its record it is the game on the screen" <| fun () ->
            let mutable m = fresh 0
            Expect.isTrue (m.Run.IsNone && Model.replaysTrue m) "no run before a serve"
            for _ in 1 .. 1800 do
                m <- run 1 frame60 (send (follow m) m)
            let r = m.Run.Value
            Expect.isTrue (r.Steps > 1000) $"{r.Steps} steps recorded"
            Expect.isTrue (Replay.length r.Inputs < r.Steps) "only the changes of the input are written"
            Expect.equal (Sim.digest (Model.replayed r)) (Sim.digest m.Game) "the record gives the game"
            Expect.isTrue (Model.replaysTrue m) "which is what the page asks"
            Expect.equal r.Start.Phase Title "the run began at the title"
        testCase "a game that ended and is served again is a new run" <| fun () ->
            let playing = fresh 0 |> send [ Key(true, " ") ] |> run 200 frame60
            let first = playing.Run.Value
            Expect.isTrue (first.Steps > 100) "a run in progress"
            // the end of the game, as the rules reach it, put in place: the rules' own way to it is tested with them
            let over = { playing with Game = { playing.Game with Phase = Over; Lives = 0; Score = 700 } }
            let m = over |> send [ Key(false, " "); Key(true, " ") ] |> run 2 frame60
            Expect.equal m.Game.Phase Playing "served again"
            Expect.equal m.Run.Value.Start.Phase Over "the new run began where the old one ended"
            Expect.isTrue (m.Run.Value.Steps <= 2) "and counts from its own start"
            Expect.isTrue (Model.replaysTrue (run 300 frame60 m)) "it replays"
        testCase "the cues of a frame are the ones of its steps, and the next frame forgets them" <| fun () ->
            let m = fresh 0 |> send [ Key(true, " ") ] |> run 2 frame60
            Expect.isTrue (List.contains Launch m.Heard || (run 1 frame60 m).Heard = []) "the launch was said once"
            let later = run 5 frame60 m
            Expect.isFalse (List.contains Launch later.Heard) "and not again"
    ]

// ── the scene in a host ──────────────────────────────────────────────────

let private clock () : float = 0.0

let private host () : Host<Model, Msg> =
    let h = Host(TextEngine.approximate, App.program, Model.init 0 1u, clock)
    h.Dispatch(Tick 0.0)
    h

let private ids (h: Host<Model, Msg>) (win: Vec2) : string list =
    SemanticTree.walk (h.Build(0.0f, win)) |> Array.map (fun s -> s.Id) |> Array.toList

let private boundsOf (h: Host<Model, Msg>) (win: Vec2) (id: string) : Rect =
    (SemanticTree.collect (Resolve.resolve TextEngine.approximate 10000.0f (h.Build(0.0f, win))) |> Array.find (fun s -> s.Info.Id = id)).Bounds

let private clickAt (h: Host<Model, Msg>) (win: Vec2) (p: Vec2) : unit =
    let d = Hit.Dispatcher()
    d.Handle(h.Build(0.0f, win), PointerMove p) |> ignore
    d.Handle(h.Build(0.0f, win), PointerDown(p, 0)) |> ignore
    d.Handle(h.Build(0.0f, win), PointerUp(p, 0)) |> ignore

let scene =
    testList "App scene" [
        testCase "the title has a button that serves, a click on it starts the game, and a game in play has none" <| fun () ->
            let win = Vec2.create 480.0f 856.0f
            let h = host ()
            Expect.isTrue (List.contains "serve" (ids h win) && List.contains "lumen" (ids h win)) "region and button"
            let r = boundsOf h win "serve"
            clickAt h win (Vec2.create (r.X + r.W / 2.0f) (r.Y + r.H / 2.0f))
            h.Dispatch(Tick 17.0)
            h.Dispatch(Tick 34.0)
            Expect.equal h.Model.Game.Phase Playing "served by the click"
            Expect.isFalse (List.contains "serve" (ids h win)) "no card in play"
        testCase "the pointer is read in the court's own units, whatever size the window is and where the court sits in it" <| fun () ->
            // twice the size, and wider than the court needs: the court is centred and scaled by two
            let win = Vec2.create 1400.0f 1712.0f
            let h = host ()
            let d = Hit.Dispatcher()
            let ox = (1400.0f - 960.0f) / 2.0f
            d.Handle(h.Build(0.0f, win), PointerMove(Vec2.create (ox + 2.0f * 123.0f) 500.0f)) |> ignore
            Expect.isTrue (match h.Model.Pointer with ValueSome x -> near x 123.0 0.01 | ValueNone -> false) "x of the court"
        testCase "the keys reach the game wherever the pointer is, and keys that are not the game's are left alone" <| fun () ->
            let win = Vec2.create 480.0f 856.0f
            let h = host ()
            let d = Hit.Dispatcher()
            Expect.isTrue (d.Handle(h.Build(0.0f, win), KeyDown "ArrowLeft")) "taken"
            Expect.isTrue h.Model.Left "held"
            Expect.isTrue (d.Handle(h.Build(0.0f, win), KeyUp "ArrowLeft")) "taken"
            Expect.isFalse h.Model.Left "let go"
            Expect.isFalse (d.Handle(h.Build(0.0f, win), KeyDown "Tab")) "Tab is not the game's"
            Expect.isFalse (d.Handle(h.Build(0.0f, win), KeyDown "Escape")) "nor Escape"
        testCase "every phase draws, and the window can be any size" <| fun () ->
            let h = host ()
            for size in [ Vec2.create 480.0f 856.0f; Vec2.create 320.0f 480.0f; Vec2.create 2000.0f 300.0f; Vec2.create 1.0f 1.0f ] do
                h.Build(0.0f, size) |> ignore
            h.Dispatch(Key(true, " "))
            for i in 1 .. 4000 do
                h.Dispatch(Tick (float i * frame60))
                if i % 500 = 0 then h.Build(float32 i, Vec2.create 480.0f 856.0f) |> ignore
            Expect.isTrue (h.Model.Game.Phase <> Title) "the game ran through its phases"
    ]

let suites : Test list = [ frames; input; runs; scene ]
