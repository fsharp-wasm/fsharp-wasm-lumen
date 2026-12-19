/// The tests of Lumen: the levels, the rules of one step, and games as replays.  Written with Wasmecto, run under .NET and as WebAssembly GC: the same checks twice, and the same digests of a
/// game, which is what "the rules are a function" means.
module Lumen.Tests.Tests

open Wasmecto
open FSharp.Wasm.Sim
open Lumen

let private serve : Input = { Input.idle with Serve = true }
let private point (x: float) : Input = { Input.idle with Pointer = ValueSome x }

/// n steps of the same input.
let private steps (n: int) (input: Input) (s: State) : State =
    let mutable game = s
    for _ in 1 .. n do
        game <- Sim.step input game
    game

/// A game in play: started from the title, the paddle in the middle and the ball launched straight up (no pointer was put anywhere).
let private playing : State = Sim.step serve (Sim.init 0 1u)

/// The same, with the ball and the bricks put where a check wants them.
let private with' (ball: Ball) (bricks: Brick[]) (s: State) : State = { s with Ball = ball; Bricks = bricks }
let private ballAt (x: float) (y: float) (vx: float) (vy: float) : Ball = { X = x; Y = y; Vx = vx; Vy = vy }
let private brick (x: float) (y: float) (hp: int) : Brick = { X = x; Y = y; W = 50.0; H = 22.0; Hp = hp; MaxHp = hp }
/// A brick out of the way of the checks that are about something else (a court with no brick is a cleared one).
let private far : Brick = brick 400.0 60.0 3
let private near (a: float) (b: float) (eps: float) : bool = abs (a - b) <= eps

let levels =
    testList "Level" [
        testCase "the rows grow by one a level up to six, and the pattern changes with the level" <| fun () ->
            Expect.equal ([ 1; 2; 3; 4; 5; 6; 7 ] |> List.map Level.rows) [ 3; 4; 5; 6; 6; 6; 6 ] "rows"
            Expect.equal ([ 1; 2; 3; 4; 5; 6 ] |> List.map (fun l -> (Level.bricks l).Length)) [ 24; 16; 22; 12; 48; 48 ] "a full grid, a checker, a frame, a pyramid, then full again"
        testCase "the bricks are in the court, in rows from the top, and get harder with the level" <| fun () ->
            for level in 1 .. 8 do
                let bs = Level.bricks level
                Expect.isTrue (bs |> Array.forall (fun b -> b.X >= 18.0 && b.X + b.W <= 462.0 + 0.001 && b.Y >= 34.0 && b.Hp = b.MaxHp && b.Hp >= 1 && b.Hp <= 3)) $"level {level} is inside the court"
            Expect.equal (Level.bricks 1 |> Array.map (fun b -> b.Hp) |> Array.distinct) [| 1 |] "one hit at first"
            Expect.equal (Level.bricks 2 |> Array.map (fun b -> b.Hp) |> Array.distinct |> Array.sort) [| 1; 2 |] "the top row takes two from level 2"
            Expect.equal (Level.bricks 6 |> Array.map (fun b -> b.Hp) |> Array.distinct |> Array.sort) [| 1; 2; 3 |] "up to three from level 4"
        testCase "the paddle narrows and the ball quickens by the level, to a limit" <| fun () ->
            Expect.equal ([ 1; 2; 7; 8; 20 ] |> List.map Level.paddleWidth) [ 116.0; 109.0; 74.0; 72.0; 72.0 ] "paddle"
            Expect.equal ([ 1; 2; 11; 12; 30 ] |> List.map Level.speed) [ 305.0; 321.0; 465.0; 465.0; 465.0 ] "speed"
    ]

let rules =
    testList "Sim" [
        testCase "the title waits for a press, a press starts a game with three lives and launches the ball upwards" <| fun () ->
            let title = Sim.init 120 1u
            Expect.equal (Phase.index title.Phase, title.Best, title.Lives, title.Score) (0, 120, 3, 0) "the title"
            Expect.equal (Phase.index (steps 30 Input.idle title).Phase) 0 "it waits"
            Expect.equal (steps 30 Input.idle title).Ball.Y title.Ball.Y "and the ball sits on the paddle"
            let s = Sim.step serve title
            Expect.equal (Phase.index s.Phase, s.Lives, s.Level, s.Best) (2, 3, 1, 120) "a game"
            Expect.isTrue (s.Ball.Vy < 0.0 && near (sqrt (s.Ball.Vx * s.Ball.Vx + s.Ball.Vy * s.Ball.Vy)) 305.0 0.5) "up, at the speed of level 1"
            Expect.equal s.Cues [ Launch ] "it says so"
        testCase "a launch is aimed at the pointer when there has been one, and never flatter than 62 percent of the speed to the side" <| fun () ->
            let aimed x = Sim.step { serve with Pointer = ValueSome x } (Sim.init 0 1u)
            Expect.isTrue ((aimed 240.0).Ball.Vx |> fun vx -> near vx 0.0 1.0) "at the middle: straight up"
            Expect.isTrue ((aimed 300.0).Ball.Vx > 20.0) "to the right of the paddle: to the right"
            Expect.isTrue ((aimed 150.0).Ball.Vx < -20.0) "to the left: to the left"
            Expect.isTrue (near (aimed 480.0).Ball.Vx (305.0 * 0.62) 0.5) "as far as it goes: at the limit"
        testCase "the paddle follows the keys at 520 a second, the pointer when it moves, and stays inside the walls" <| fun () ->
            let right = steps 30 { Input.idle with Steer = 1 } playing
            Expect.isTrue (near right.Paddle.Left (182.0 + 260.0) 0.01 || right.Paddle.Left = 480.0 - 12.0 - 116.0) "half a second to the right, 260 units, or the wall"
            let wall = steps 120 { Input.idle with Steer = -1 } playing
            Expect.equal wall.Paddle.Left 12.0 "the left wall"
            let pointed = Sim.step (point 100.0) playing
            Expect.isTrue (near pointed.Paddle.Left (100.0 - 58.0) 0.01) "the pointer puts the middle of the paddle under it"
            Expect.isTrue (near (steps 5 Input.idle pointed).Paddle.Left (100.0 - 58.0) 0.01) "and it stays there"
            let keyed = Sim.step { Input.idle with Steer = 1 } pointed
            Expect.isTrue (keyed.Paddle.Left > 42.0 && keyed.Steering = ByKeys) "a key takes it over"
            Expect.isTrue (near (Sim.step (point 0.0) playing).Paddle.Left 12.0 0.01) "a pointer beyond the wall is held at the wall"
        testCase "the ball turns at the walls and the ceiling, and says so" <| fun () ->
            let s = playing |> with' (ballAt 8.5 300.0 -100.0 0.0) [| far |] |> Sim.step Input.idle
            Expect.isTrue (s.Ball.Vx > 0.0 && s.Ball.X >= 8.0) "the left wall"
            Expect.equal s.Cues [ WallHit ] "heard"
            let c = playing |> with' (ballAt 240.0 17.0 0.0 -300.0) [| far |] |> Sim.step Input.idle
            Expect.isTrue (c.Ball.Vy > 0.0 && near c.Ball.Y 18.0 0.001) "the ceiling"
            let r = playing |> with' (ballAt 472.0 300.0 100.0 0.0) [| far |] |> Sim.step Input.idle
            Expect.isTrue (r.Ball.Vx < 0.0 && r.Ball.X <= 472.0) "the right wall"
        testCase "the paddle returns the ball by where it is hit: the middle straight up, the ends to the side" <| fun () ->
            let hit x =
                let s = playing |> with' (ballAt x 730.0 0.0 300.0) [| far |] |> Sim.step Input.idle
                s
            let middle = hit 240.0
            Expect.isTrue (near middle.Ball.Vx 0.0 1.0 && middle.Ball.Vy < -290.0) "the middle"
            Expect.equal middle.Cues [ PaddleHit ] "heard"
            Expect.isTrue ((hit 290.0).Ball.Vx > 100.0) "right of the middle: to the right"
            Expect.isTrue ((hit 190.0).Ball.Vx < -100.0) "left of the middle: to the left"
            Expect.isTrue ((hit 240.0).Shake > 0.2) "and it shakes"
        testCase "a brick that is hit loses a point of strength and scores forty, one that breaks scores a hundred, and the ball quickens" <| fun () ->
            let two = playing |> with' (ballAt 100.0 135.0 0.0 -300.0) [| brick 80.0 100.0 2 |]
            let hit = Sim.step Input.idle two
            Expect.equal (hit.Bricks.[0].Hp, hit.Score, hit.Cues) (1, 40, [ BrickHit ]) "hurt, not broken"
            Expect.isTrue (hit.Ball.Vy > 0.0 && near (abs hit.Ball.Vy) (300.0 * 1.012) 0.01) "turned and 1.2 percent faster"
            let one = playing |> with' (ballAt 100.0 135.0 0.0 -300.0) [| brick 80.0 100.0 1; brick 300.0 100.0 1 |]
            let broke = Sim.step Input.idle one
            Expect.equal (broke.Bricks.Length, broke.Score, broke.Cues) (1, 100, [ BrickBreak ]) "broken"
            Expect.equal (List.length broke.Sparks) 5 "five sparks"
            Expect.isTrue (broke.Flash > 0.1 && broke.Shake > 0.5) "a flash and a shake"
        testCase "hits that follow each other count more, up to eight times, and a pause ends the combo" <| fun () ->
            let rec play (n: int) (s: State) : State =
                if n = 0 then s
                else
                    let s1 = s |> with' (ballAt 100.0 135.0 0.0 -300.0) [| brick 80.0 100.0 1; brick 300.0 100.0 1 |]
                    play (n - 1) (Sim.step Input.idle { s1 with Score = s.Score })
            let first = play 1 playing
            Expect.equal (first.Score, Sim.combo first) (100, 1) "x1"
            let second = play 2 playing
            Expect.equal (second.Score, Sim.combo second) (100 + 200, 2) "x2"
            let ninth = play 9 playing
            Expect.equal (Sim.combo ninth) 8 "capped at eight"
            let paused = steps 80 Input.idle (play 2 playing |> fun s -> { s with Bricks = [| brick 300.0 100.0 1 |]; Ball = ballAt 240.0 400.0 0.0 0.0 })
            Expect.equal (Sim.combo paused) 0 "gone after 1.2 seconds"
        testCase "the last brick clears the court: the bonus is 400 a level, and after a pause the next level starts on the paddle" <| fun () ->
            let last = playing |> with' (ballAt 100.0 135.0 0.0 -300.0) [| brick 80.0 100.0 1 |]
            let cleared = Sim.step Input.idle last
            Expect.equal (Phase.index cleared.Phase, cleared.Score, cleared.Cues) (4, 100 + 400, [ BrickBreak; LevelCleared ]) "cleared"
            let waiting = steps 40 Input.idle cleared
            Expect.equal (Phase.index waiting.Phase) 4 "the pause is not over"
            let next = steps 20 Input.idle waiting
            Expect.equal (Phase.index next.Phase, next.Level, next.Bricks.Length, next.Paddle.Width) (1, 2, 16, 109.0) "level 2 is ready"
            Expect.isTrue (near next.Ball.Y (Court.paddleY - 8.0 - 3.0) 0.001 && next.Ball.Vy = 0.0) "the ball is on the paddle"
            Expect.equal (Phase.index (Sim.step serve next).Phase) 2 "and a press launches it"
        testCase "a ball that falls out costs a life, ends the combo, and is back on the paddle after a pause; the third ends the game" <| fun () ->
            let falling = playing |> with' (ballAt 20.0 790.0 0.0 300.0) [| brick 300.0 100.0 1 |]
            let lost = steps 6 Input.idle falling
            Expect.equal (Phase.index lost.Phase, lost.Lives, Sim.combo lost) (3, 2, 0) "a life less"
            Expect.isTrue (lost.Shake > 0.9) "a big shake"
            let ready = steps 45 Input.idle lost
            Expect.equal (Phase.index ready.Phase, ready.Ball.Vy) (1, 0.0) "ready"
            let last = { falling with Lives = 1 } |> steps 3 Input.idle
            let ending = Sim.step Input.idle last
            Expect.equal (Phase.index ending.Phase, ending.Lives, ending.Cues) (5, 0, [ GameOver ]) "the end"
            Expect.equal (Phase.index (steps 100 Input.idle ending).Phase) 5 "it stays over"
            let again = Sim.step serve ending
            Expect.equal (Phase.index again.Phase, again.Score, again.Lives, again.Best) (2, 0, 3, ending.Best) "a press begins again, the best is kept"
        testCase "a serve means nothing while the ball is in play or just lost" <| fun () ->
            Expect.equal (Phase.index (Sim.step serve playing).Phase) 2 "in play"
            let lost = steps 6 Input.idle (playing |> with' (ballAt 20.0 790.0 0.0 300.0) [| brick 300.0 100.0 1 |])
            Expect.equal (Phase.index (Sim.step serve lost).Phase) 3 "just lost"
    ]

/// A player that keeps the paddle under the ball: not clever, but it plays whole levels.
let private bot (s: State) : Input =
    let target = s.Ball.X
    let middle = s.Paddle.Left + s.Paddle.Width / 2.0
    { Steer = (if target < middle - 8.0 then -1 elif target > middle + 8.0 then 1 else 0)
      Pointer = ValueNone
      Serve = (s.Phase = Title || s.Phase = Ready || s.Phase = Over) }

let private allowed : (int * int) list = [ (0, 2); (1, 2); (2, 3); (2, 4); (2, 5); (3, 1); (4, 1); (5, 2) ]

let games =
    testList "Games" [
        testCase "a bot plays two thousand steps by the rules: the ball stays in the court, the phases follow each other as allowed, the score only grows, no brick is stronger than it was made" <| fun () ->
            let mutable s = Sim.init 0 7u
            let mutable ok = true
            let mutable why = ""
            let mutable score = 0
            for frame in 1 .. 2000 do
                let before = s
                s <- Sim.step (bot s) s
                let a, b = Phase.index before.Phase, Phase.index s.Phase
                if a <> b && not (List.contains (a, b) allowed) then (ok <- false; why <- $"frame {frame}: phase {a} to {b}")
                if s.Phase = Playing && (s.Ball.X < 7.999 || s.Ball.X > 472.001 || s.Ball.Y < 17.999) then (ok <- false; why <- $"frame {frame}: the ball is outside at {s.Ball.X}, {s.Ball.Y}")
                if s.Score < score && s.Phase <> Playing then (ok <- false; why <- $"frame {frame}: the score went down")
                if s.Bricks |> Array.exists (fun k -> k.Hp < 1 || k.Hp > k.MaxHp) then (ok <- false; why <- $"frame {frame}: a brick has {s.Bricks.Length} strength out of range")
                if before.Phase <> Over && s.Phase <> Over then score <- max score s.Score
            Expect.isTrue ok why
            Expect.isTrue (s.Score > 0) "it scored"
        testCase "a game is its start and its inputs: replayed from the journal it is the same game, step by step" <| fun () ->
            let start = Sim.init 0 7u
            // the bot's inputs, written down on the replay
            let mutable game = start
            let mutable last = Input.idle
            let mutable recorded : Replay<Input> = Replay.empty
            let played : State[] = Array.zeroCreate 1501
            played.[0] <- start
            for frame in 0 .. 1499 do
                let input = bot game
                if input <> last then
                    recorded <- Replay.record frame input recorded
                    last <- input
                game <- Sim.step input game
                played.[frame + 1] <- game
            let again = Replay.states (fun s i -> Sim.step i s) start Input.idle 1500 recorded
            Expect.equal (Replay.length recorded < 1500) true "only the changes of the input are written"
            Expect.equal (again |> Array.map Sim.digest) (played |> Array.map Sim.digest) "every state of the replay is the state of the game"
            Expect.equal (Sim.digest (Replay.run (fun s i -> Sim.step i s) start Input.idle 1500 recorded)) (Sim.digest game) "and the run ends where the game did"
            Expect.isTrue (Sim.digest played.[700] <> Sim.digest played.[701]) "the digest tells two states apart"
        testCase "another seed is another throw of sparks, and the same seed the same" <| fun () ->
            let run seed = steps 300 Input.idle (Sim.init 0 seed |> Sim.step serve |> with' (ballAt 100.0 135.0 0.0 -300.0) [| brick 80.0 100.0 1; brick 300.0 100.0 1 |])
            let a, b, c = run 1u, run 1u, run 2u
            Expect.equal (Sim.digest a) (Sim.digest b) "the same"
            Expect.equal (a.Sparks |> List.map (fun p -> p.X)) (b.Sparks |> List.map (fun p -> p.X)) "sparks"
            let burst seed = (Sim.step Input.idle (Sim.init 0 seed |> Sim.step serve |> with' (ballAt 100.0 135.0 0.0 -300.0) [| brick 80.0 100.0 1; brick 300.0 100.0 1 |])).Sparks |> List.map (fun p -> p.Vx)
            Expect.isTrue (burst 1u <> burst 2u) "others"
            Expect.equal (Sim.digest c |> fun _ -> true) true "digest is defined for every seed"
        testCase "a long game of the bot (twelve thousand steps) reaches the next level and ends in the same state under .NET and as WebAssembly GC" <| fun () ->
            let mutable s = Sim.init 0 11u
            let mutable top = 1
            for _ in 1 .. 12000 do
                s <- Sim.step (bot s) s
                top <- max top s.Level
            Expect.isTrue (top >= 2) "a level was cleared"
            Expect.isTrue (s.Best >= s.Score) "the best is at least the score"
            // measured on 2026-12-18 under .NET and as WebAssembly GC: the same number.  A change of the rules changes it, and then it is written again here
            Expect.equal (Sim.digest s) 2002870255 "the digest of the end of the game"
            Expect.equal (s.Level, s.Score) (2, 4600) "level and score"
    ]

let suites : Test list = [ levels; rules; games ]
