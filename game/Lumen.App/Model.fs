namespace Lumen.App

open FSharp.Wasm.Sim
open FSharp.Gui
open Lumen

/// A game that can be played again: the state it began in and what the player did, frame by frame.  It is a recording and a test at once: `Replay.run` over it is the game as it was.
type Run = { Start: State; Inputs: Replay<Input>; Last: Input; Steps: int }

/// The page's side of the game: the game itself, the clock that turns frames of any length into steps of 1/60 s, what the player holds and has done since the last step, and the run being recorded.
type Model =
    { Game: State
      Clock: Clock
      /// When the last frame was, in milliseconds.
      LastMs: float voption
      Left: bool
      Right: bool
      /// The serve key is down: the repeats of a held key are not serves.
      ServeKey: bool
      /// Where the pointer was put since the last step, and a serve asked for since then: the next step takes them.
      Pointer: float voption
      Serve: bool
      Run: Run voption
      /// What was said in the last frame, in order: the page decides how it sounds.
      Heard: Cue list }

type Msg =
    /// A frame, with the time of the host in milliseconds.
    | Tick of nowMs: float
    /// The pointer moved or went down, at this x of the court.
    | PointerAt of float
    /// The pointer was let go, at this x of the court: that serves, where a serve means anything.
    | Lift of float
    | Key of down: bool * key: string
    /// The page lost the focus: nothing is held any more.
    | Blur
    | Gui of UiMsg

module Keys =
    let left (k: string) : bool = k = "ArrowLeft" || k = "a" || k = "A"
    let right (k: string) : bool = k = "ArrowRight" || k = "d" || k = "D"
    let serve (k: string) : bool = k = " " || k = "Enter" || k = "ArrowUp"

module Model =

    /// A frame is at most three steps behind (the page that was in the background does not play what it missed) and runs at most four.
    let private clock : Clock = Clock.create Sim.hz 4 3.0

    let init (best: int) (seed: uint32) : Model =
        { Game = Sim.init best seed; Clock = clock; LastMs = ValueNone; Left = false; Right = false; ServeKey = false
          Pointer = ValueNone; Serve = false; Run = ValueNone; Heard = [] }

    let private steer (m: Model) : int = (if m.Right then 1 else 0) - (if m.Left then 1 else 0)

    /// A game starts at a serve from the title or the end: the recording begins with the state it starts from and the press that starts it.
    let private record (input: Input) (m: Model) : Run voption =
        let starts = input.Serve && (m.Game.Phase = Title || m.Game.Phase = Over)
        match m.Run with
        | _ when starts -> ValueSome { Start = m.Game; Inputs = Replay.record 0 input Replay.empty; Last = input; Steps = 1 }
        | ValueSome r ->
            let inputs, last = if input = r.Last then r.Inputs, r.Last else Replay.record r.Steps input r.Inputs, input
            ValueSome { r with Inputs = inputs; Last = last; Steps = r.Steps + 1 }
        | ValueNone -> ValueNone

    let private once (input: Input) (m: Model) : Model =
        let game = Sim.step input m.Game
        { m with Game = game; Run = record input m; Heard = m.Heard @ game.Cues }

    /// `n` steps: the first carries the pointer and the serve, all of them the keys that are held.
    let rec private steps (i: int) (n: int) (m: Model) : Model =
        if i >= n then m
        else
            let input = { Steer = steer m; Pointer = (if i = 0 then m.Pointer else ValueNone); Serve = i = 0 && m.Serve }
            steps (i + 1) n (once input m)

    let update (m: Model) (msg: Msg) : Model =
        match msg with
        | Tick now ->
            let dt = match m.LastMs with ValueSome last -> (now - last) / 1000.0 | ValueNone -> 0.0
            let clock, n = Clock.feed dt m.Clock
            let m1 = { m with Clock = clock; LastMs = ValueSome now; Heard = [] }
            // a frame that is no step yet keeps what was asked, for the next one
            if n = 0 then m1 else { steps 0 n m1 with Pointer = ValueNone; Serve = false }
        | PointerAt x -> { m with Pointer = ValueSome x }
        | Lift x -> { m with Pointer = ValueSome x; Serve = true }
        | Key(down, k) ->
            if Keys.left k then { m with Left = down }
            elif Keys.right k then { m with Right = down }
            elif Keys.serve k then
                if down then (if m.ServeKey then m else { m with ServeKey = true; Serve = true })
                else { m with ServeKey = false }
            else m
        | Blur -> { m with Left = false; Right = false; ServeKey = false }
        | Gui _ -> m

    /// The game as it was recorded, played again from where the run began: what a replay of the same inputs gives, which must be the game as it is.
    let replayed (r: Run) : State = Replay.run (fun s i -> Sim.step i s) r.Start Input.idle r.Steps r.Inputs

    /// Whether the recording of the run in progress gives the game that is on the screen: the check that the page's tests ask for.  True when no run has begun.
    let replaysTrue (m: Model) : bool =
        match m.Run with
        | ValueSome r -> Sim.digest (replayed r) = Sim.digest m.Game
        | ValueNone -> true
