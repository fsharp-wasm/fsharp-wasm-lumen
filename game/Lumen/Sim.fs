namespace Lumen

open FSharp.Wasm.Sim

/// Where the game is: the title, the ball on the paddle (after a lost ball or a cleared court), the ball in play, a ball just lost, a court just cleared, and the end.
type Phase =
    | Title
    | Ready
    | Playing
    | Lost
    | Cleared
    | Over

/// What the game says out loud: the step does not play a sound, it names what happened and the host decides how it sounds.
type Cue =
    | PaddleHit
    | BrickHit
    | BrickBreak
    | WallHit
    | Launch
    | BallLost
    | LevelCleared
    | GameOver

/// What the player did in one frame.  `Steer` is -1 (left), 0 or 1 (right), held keys; `Pointer` is where the pointer was put in the court's units, when it was moved in this frame; `Serve` is a press that
/// is meant to start or launch, and holds for one frame.
type Input = { Steer: int; Pointer: float voption; Serve: bool }

module Input =
    let idle : Input = { Steer = 0; Pointer = ValueNone; Serve = false }

type Ball = { X: float; Y: float; Vx: float; Vy: float }

/// The paddle's left edge and width.
type Paddle = { Left: float; Width: float }

/// Who moves the paddle: the keys while one is held, the pointer when it was last moved.
type Steering =
    | ByKeys
    | ByPointer

/// The whole game at one moment, and nothing else: no clock and no random generator outside it, so the next state is a function of this one and an input.
type State =
    { Phase: Phase
      Level: int
      Score: int
      Best: int
      Lives: int
      Paddle: Paddle
      Ball: Ball
      /// The last three places of the ball, newest first.
      Trail: (float * float) list
      Bricks: Brick[]
      /// How fast the ball is launched in this level.
      Speed: float
      Combo: int
      /// How long a hit still counts as the next of a combo.
      ComboLeft: float
      Steering: Steering
      /// Where the pointer was put last: a launch is aimed at it.
      Aim: float voption
      /// What the phase waits for: a lost ball and a cleared court show for a while.
      Timer: float
      Time: float
      Shake: float
      Flash: float
      Sparks: Particle list
      Rng: Rng
      /// What happened in the last step, in order.
      Cues: Cue list }

module Phase =
    /// The numbers the page's tests and the old module used.
    let index (p: Phase) : int =
        match p with
        | Title -> 0
        | Ready -> 1
        | Playing -> 2
        | Lost -> 3
        | Cleared -> 4
        | Over -> 5

module Sim =

    /// The length of a step: the rules run at 60 steps a second whatever the frame rate is (see `Clock`).
    let hz = 60.0
    let dt = 1.0 / hz

    let private clamp (lo: float) (hi: float) (x: float) : float = max lo (min hi x)

    let private spark : Particles.Burst =
        { MinSpeed = 110.0; MaxSpeed = 230.0; Spread = 6.283185307179586; Lift = -80.0; MinLife = 0.42; MaxLife = 0.6; Kinds = 3 }

    let private center (p: Paddle) : float = p.Left + p.Width / 2.0

    /// The ball on the paddle, still, with no trail behind it.
    let private stick (s: State) : State =
        let x = center s.Paddle
        let y = Court.paddleY - Court.ballRadius - 3.0
        { s with Ball = { X = x; Y = y; Vx = 0.0; Vy = 0.0 }; Trail = [ (x, y); (x, y); (x, y) ] }

    /// A level: its bricks, a paddle of its width in the middle, its speed, the ball on the paddle.
    let private prepare (level: int) (s: State) : State =
        let w = Level.paddleWidth level
        stick { s with Level = level; Paddle = { Left = (Court.width - w) / 2.0; Width = w }; Speed = Level.speed level; Bricks = Level.bricks level }

    let private beginGame (s: State) : State =
        prepare 1 { s with Score = 0; Lives = 3; Combo = 0; ComboLeft = 0.0; Flash = 0.0; Shake = 0.0; Sparks = [] }

    /// The game before the first press: the title, with the best score of earlier games and the seed of the sparks.
    let init (best: int) (seed: uint32) : State =
        prepare 1
            { Phase = Title; Level = 1; Score = 0; Best = best; Lives = 3
              Paddle = { Left = 182.0; Width = 116.0 }
              Ball = { X = 240.0; Y = 720.0; Vx = 0.0; Vy = 0.0 }
              Trail = []; Bricks = [||]; Speed = Level.speed 1
              Combo = 0; ComboLeft = 0.0; Steering = ByKeys; Aim = ValueNone
              Timer = 0.0; Time = 0.0; Shake = 0.0; Flash = 0.0
              Sparks = []; Rng = Rng.create seed; Cues = [] }

    let private say (cue: Cue) (s: State) : State = { s with Cues = s.Cues @ [ cue ] }

    /// A hit counts for its points times the combo (the hits that follow each other within 1.2 seconds, up to eight).
    let private award (points: int) (s: State) : State =
        let combo = if s.ComboLeft > 0.0 then min 8 (s.Combo + 1) else 1
        let score = s.Score + points * combo
        { s with Combo = combo; ComboLeft = 1.2; Score = score; Best = max s.Best score }

    /// The ball leaves the paddle: straight up and a little right, or, when the pointer has been put somewhere, towards it.
    let private launch (s: State) : State =
        let s = stick s
        let speed = s.Speed
        let aimed =
            match s.Aim with
            | ValueSome x -> (x - center s.Paddle) / (s.Paddle.Width / 2.0) * speed * 0.46
            | ValueNone -> 72.0
        let limit = speed * 0.62
        let vx = clamp (-limit) limit aimed
        say Launch { s with Phase = Playing; Ball = { s.Ball with Vx = vx; Vy = -(sqrt (speed * speed - vx * vx)) } }

    /// Where the pointer was put is where a launch aims, and it is known before the press of the same frame is served (the press and the move of one frame are one gesture).
    let private aimAt (input: Input) (s: State) : State =
        match input.Pointer with
        | ValueSome x -> { s with Aim = ValueSome (clamp 0.0 Court.width x) }
        | ValueNone -> s

    /// The paddle follows the keys, or the pointer, whichever was used last; it stays within the walls.
    let private steer (input: Input) (s: State) : State =
        let left, steering =
            match input.Steer, input.Pointer, s.Steering, s.Aim with
            | k, _, _, _ when k <> 0 -> s.Paddle.Left + float k * 520.0 * dt, ByKeys
            | _, ValueSome _, _, ValueSome a -> a - s.Paddle.Width / 2.0, ByPointer
            | _, _, ByPointer, ValueSome a -> a - s.Paddle.Width / 2.0, ByPointer
            | _ -> s.Paddle.Left, s.Steering
        { s with Steering = steering; Paddle = { s.Paddle with Left = clamp Court.margin (Court.width - Court.margin - s.Paddle.Width) left } }

    let private move (s: State) : State =
        let b = s.Ball
        { s with Trail = (b.X, b.Y) :: List.truncate 2 s.Trail; Ball = { b with X = b.X + b.Vx * dt; Y = b.Y + b.Vy * dt } }

    let private walls (s: State) : State =
        let r = Court.ballRadius
        let b = s.Ball
        let s1 =
            if b.X < r then say WallHit { s with Ball = { b with X = r; Vx = abs b.Vx } }
            elif b.X > Court.width - r then say WallHit { s with Ball = { b with X = Court.width - r; Vx = -(abs b.Vx) } }
            else s
        let b1 = s1.Ball
        if b1.Y < r + Court.ceiling then say WallHit { s1 with Ball = { b1 with Y = r + Court.ceiling; Vy = abs b1.Vy } } else s1

    /// The paddle returns the ball by where it is hit: the middle straight up, the ends up to 60 degrees to the side, and never flatter than 80 a second upwards.
    let private paddle (s: State) : State =
        let b = s.Ball
        let p = s.Paddle
        let r = Court.ballRadius
        let top = Court.paddleY
        if b.Vy > 0.0 && b.Y + r >= top && b.Y <= top + Court.paddleHeight && b.X >= p.Left - r && b.X <= p.Left + p.Width + r then
            let angle = (b.X - center p) / (p.Width / 2.0) * 1.05
            let speed = sqrt (b.Vx * b.Vx + b.Vy * b.Vy)
            let vy = min (-80.0) (-(abs (cos angle * speed)))
            say PaddleHit { s with Ball = { b with Vx = sin angle * speed; Vy = vy; Y = top - r - 0.6 }; Shake = s.Shake + 0.22 }
        else s

    /// How far the ball's centre is from the nearest point of a brick, as (dx, dy), when it touches it.
    let private touch (b: Ball) (k: Brick) : (float * float) voption =
        let nx = if b.X < k.X then k.X elif b.X > k.X + k.W then k.X + k.W else b.X
        let ny = if b.Y < k.Y then k.Y elif b.Y > k.Y + k.H then k.Y + k.H else b.Y
        let dx = b.X - nx
        let dy = b.Y - ny
        if dx * dx + dy * dy <= Court.ballRadius * Court.ballRadius then ValueSome (dx, dy) else ValueNone

    /// The ball bounces off the face of the brick it came from; the corner is told by which distance is larger.
    let private bounce (b: Ball) (k: Brick) (dx: float) (dy: float) : Ball =
        let r = Court.ballRadius
        if dx = 0.0 && dy = 0.0 then { b with Vy = -(abs b.Vy); Y = k.Y - r - 0.4 }
        elif abs dx > abs dy then
            if dx < 0.0 then { b with Vx = -(abs b.Vx); X = k.X - r - 0.4 } else { b with Vx = abs b.Vx; X = k.X + k.W + r + 0.4 }
        elif dy < 0.0 then { b with Vy = -(abs b.Vy); Y = k.Y - r - 0.4 }
        else { b with Vy = abs b.Vy; Y = k.Y + k.H + r + 0.4 }

    /// Every hit makes the ball 1.2 percent faster, up to 520.
    let private quicken (b: Ball) : Ball =
        let speed = sqrt (b.Vx * b.Vx + b.Vy * b.Vy)
        if speed > 1.0 && speed < 520.0 then { b with Vx = b.Vx * 1.012; Vy = b.Vy * 1.012 } else b

    let private without (i: int) (xs: Brick[]) : Brick[] = Array.init (xs.Length - 1) (fun j -> if j < i then xs.[j] else xs.[j + 1])

    /// The first brick the ball touches in this step takes the hit (one a step): it loses a point of strength and breaks at none, with sparks, a flash and the points of a break.
    let private bricks (s: State) : State =
        match Array.tryFindIndex (fun k -> (touch s.Ball k).IsSome) s.Bricks with
        | None -> s
        | Some i ->
            let k = s.Bricks.[i]
            let dx, dy = (touch s.Ball k).Value
            let ball = quicken (bounce s.Ball k dx dy)
            if k.Hp <= 1 then
                let fresh, rng = Particles.burst spark 5 (k.X + k.W / 2.0) (k.Y + k.H / 2.0) s.Rng
                say BrickBreak
                    (award 100
                        { s with
                            Ball = ball
                            Bricks = without i s.Bricks
                            Shake = s.Shake + 0.55
                            Flash = 0.16
                            Sparks = Particles.add 22 fresh s.Sparks
                            Rng = rng })
            else
                say BrickHit
                    (award 40
                        { s with
                            Ball = ball
                            Bricks = Array.mapi (fun j b -> if j = i then { b with Hp = b.Hp - 1 } else b) s.Bricks
                            Shake = s.Shake + 0.28 })

    /// The court is clear: a bonus of 400 a level, and a pause before the next one.  The ball is gone: a life less, and the end when there are none.
    let private outcome (s: State) : State =
        if s.Phase <> Playing then s
        elif s.Bricks.Length = 0 then
            let score = s.Score + 400 * s.Level
            say LevelCleared { s with Phase = Cleared; Score = score; Best = max s.Best score; Timer = 0.85; Flash = 0.28 }
        elif s.Ball.Y - Court.ballRadius > Court.height then
            let s1 = { s with Lives = s.Lives - 1; Combo = 0; ComboLeft = 0.0; Shake = 1.1 }
            if s1.Lives <= 0 then say GameOver { s1 with Phase = Over } else say BallLost { s1 with Phase = Lost; Timer = 0.62 }
        else s

    let private physics (s: State) : State = s |> move |> walls |> paddle |> bricks |> outcome

    /// The pause after a lost ball or a cleared court ends: the ball is on the paddle again, in the next level when the court was cleared.
    let private wait (s: State) : State =
        match s.Phase with
        | Lost | Cleared ->
            let s1 = { s with Timer = s.Timer - dt }
            if s1.Timer > 0.0 then s1
            elif s1.Phase = Lost then stick { s1 with Phase = Ready }
            else prepare (s1.Level + 1) { s1 with Phase = Ready }
        | _ -> s

    /// A press starts a game from the title or the end, and launches the ball from the paddle.
    let private serve (input: Input) (s: State) : State =
        if not input.Serve then s
        else
            match s.Phase with
            | Title | Over -> launch (beginGame s)
            | Ready -> launch s
            | _ -> s

    /// The decay of what is only for the eye: the shake, the flash, the sparks, the combo.
    let private fade (s: State) : State =
        { s with
            Cues = []
            Time = s.Time + dt
            Shake = max 0.0 (s.Shake - dt * 1.7)
            Flash = max 0.0 (s.Flash - dt)
            Sparks = Particles.step 460.0 dt s.Sparks
            ComboLeft = (if s.ComboLeft > 0.0 then s.ComboLeft - dt else s.ComboLeft)
            Combo = (if s.ComboLeft > 0.0 then s.Combo else 0) }

    /// One step of 1/60 s: the game as it is and what the player did, and the game after.
    let step (input: Input) (s: State) : State =
        let s1 = s |> fade |> wait |> aimAt input |> serve input
        match s1.Phase with
        | Playing -> s1 |> steer input |> physics
        | Title | Ready -> s1 |> steer input |> stick
        | Lost | Cleared | Over -> s1

    /// The combo as the page shows it: gone when the window of the hits has run out.
    let combo (s: State) : int = if s.ComboLeft > 0.0 then s.Combo else 0

    /// A number that is the same for the same game: what two runs are compared by (the position of the ball to a thousandth, the bricks and their strength, the score).  Under .NET and as
    /// WebAssembly GC it must be the same, which is what the replay check of the page is.
    let digest (s: State) : int =
        let mix (h: int) (v: int) : int = (h ^^^ v) * 16777619
        let thousandths (x: float) : int = int (floor (x * 1000.0 + 0.5))
        [ Phase.index s.Phase; s.Level; s.Score; s.Best; s.Lives; s.Combo; s.Bricks.Length
          s.Bricks |> Array.sumBy (fun k -> k.Hp)
          thousandths s.Ball.X; thousandths s.Ball.Y; thousandths s.Ball.Vx; thousandths s.Ball.Vy
          thousandths s.Paddle.Left; thousandths s.Time; thousandths s.Shake; List.length s.Sparks ]
        |> List.fold mix (-2128831035)
