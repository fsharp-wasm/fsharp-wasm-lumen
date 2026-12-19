/// The .NET run of the suites: TAP on standard output, exit code = number of failures.
module Lumen.Tests.Program

[<EntryPoint>]
let main _ = if Wasmecto.Runner.runAll (fun line -> printfn "%s" line) (Lumen.Tests.Tests.suites @ Lumen.Tests.AppTests.suites) = 0 then 0 else 1
