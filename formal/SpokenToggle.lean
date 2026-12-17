import Std

namespace DraMark.SpokenToggle

abbrev Line := List UInt16

def marker : Line := [0x002B, 0x002B]

def isSpaceOrTab (unit : UInt16) : Bool :=
  unit == 0x0020 || unit == 0x0009

def trimRight (line : Line) : Line :=
  (line.reverse.dropWhile isSpaceOrTab).reverse

def stripLineComment (line : Line) (cut : Option Nat) : Line :=
  match cut with
  | none => line
  | some i => trimRight (line.take i)

def isSpokenToggleBefore (line : Line) (cut : Option Nat) : Bool :=
  trimRight (stripLineComment line cut) == marker

def isSpokenToggleAfter (line : Line) (cut : Option Nat) : Bool :=
  if marker.isPrefixOf line then isSpokenToggleBefore line cut else false

private theorem trimRight_prefix (line : Line) : trimRight line <+: line := by
  simpa only [trimRight, List.reverse_reverse] using
    (List.dropWhile_suffix (l := line.reverse) isSpaceOrTab).reverse

theorem isSpokenToggle_equiv (line : Line) (cut : Option Nat) :
    isSpokenToggleAfter line cut = isSpokenToggleBefore line cut := by
  unfold isSpokenToggleAfter
  cases h : isSpokenToggleBefore line cut with
  | false => simp
  | true =>
    have bodyPrefix : stripLineComment line cut <+: line := by
      cases cut with
      | none => simp [stripLineComment]
      | some i => exact (trimRight_prefix (line.take i)).trans (List.take_prefix i line)
    have starts : marker.isPrefixOf line = true := by
      apply List.isPrefixOf_iff_prefix.mpr
      rw [← (beq_iff_eq.mp h)]
      exact (trimRight_prefix _).trans bodyPrefix
    simp [starts]

#print axioms isSpokenToggle_equiv

end DraMark.SpokenToggle
