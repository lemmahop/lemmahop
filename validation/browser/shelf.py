"""The courses on the start page of a test."""


def examples(p):
    """The two example courses, as if the learner had chosen them instead of the course about the app."""
    p.wait_for_function("!!window.Courses && !!window.App")
    p.evaluate("Courses.open('learning'); Courses.open('chance'); Courses.remove('lemmahop'); App.go('today')")
