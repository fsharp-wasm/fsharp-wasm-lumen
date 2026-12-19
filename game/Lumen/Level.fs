namespace Lumen

/// The court is 480 wide and 800 high, y downwards; everything the rules say is in these units.
module Court =
    let width = 480.0
    let height = 800.0
    /// The paddle may not go nearer the walls than this.
    let margin = 12.0
    /// The ceiling: the ball turns under it, its centre `ballRadius + ceiling` from the top.
    let ceiling = 10.0
    let paddleY = 742.0
    let paddleHeight = 14.0
    let ballRadius = 8.0

/// A brick: its box, what it can still take and what it could take when new (a damaged brick is drawn with a crack).
type Brick = { X: float; Y: float; W: float; H: float; Hp: int; MaxHp: int }

/// What a level is made of: how many rows, which bricks are there, how hard they are, how wide the paddle and how fast the ball.
module Level =
    let columns = 8

    /// Two rows more than the level, at most six.
    let rows (level: int) : int = min 6 (2 + level)

    /// The first levels have bricks that break at once, then the top row takes two, then it goes 1, 2, 3 by row.
    let hp (level: int) (row: int) : int =
        if level < 2 then 1
        elif level < 4 then (if row = 0 then 2 else 1)
        else 1 + row % 3

    /// Which of the grid's places hold a brick: all (levels 1, 5, ...), a checker (2), a frame (3), a pyramid (4), by `level % 5`.
    let keeps (level: int) (rows: int) (row: int) (col: int) : bool =
        match level % 5 with
        | 2 -> (row + col) % 2 = 0
        | 3 -> col = 0 || col = columns - 1 || row = 0 || row = rows - 1
        | 4 -> abs (float col - 3.5) + float row <= 3.2
        | _ -> true

    let private gap = 7.0
    let private margin = 18.0
    let private top = 34.0
    let private brickHeight = 22.0
    let private brickWidth = (Court.width - margin * 2.0 - gap * float (columns - 1)) / float columns

    /// The bricks of a level, row by row.
    let bricks (level: int) : Brick[] =
        let rows = rows level
        [| for index in 0 .. columns * rows - 1 do
            let row = index / columns
            let col = index % columns
            if keeps level rows row col then
                let hp = hp level row
                yield { X = margin + float col * (brickWidth + gap); Y = top + float row * (brickHeight + gap); W = brickWidth; H = brickHeight; Hp = hp; MaxHp = hp } |]

    /// The paddle gets narrower by seven a level, down to 72.
    let paddleWidth (level: int) : float = max 72.0 (116.0 - 7.0 * float (level - 1))

    /// The ball gets faster by sixteen a level, up to 465.
    let speed (level: int) : float = min 465.0 (305.0 + 16.0 * float (level - 1))
