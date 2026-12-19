namespace Lumen.App

open FSharp.Math
open FSharp.Graphics.Core
open FSharp.Gui
open FSharp.Graphics.Scene

/// The game as a program for a host: the window's own messages are `Gui`, and nothing else is asked of the platform here (the sound and the best score are the page's, which reads the
/// model after a frame).
module App =

    let program : Program<Model, Msg> =
        { Update = Model.update
          Lift = Gui
          Unlift = (function Gui u -> Some u | _ -> None)
          Focus = (fun _ _ -> None)
          Theme = (fun _ _ -> Theme.dark)
          Fit = (fun _ _ -> None)
          View = View.view }

    /// A host that runs the game on a canvas.
    let start (text: ITextEngine) (best: int) (seed: uint32) (clock: unit -> float) : Host<Model, Msg> =
        Host(text, program, Model.init best seed, clock)
