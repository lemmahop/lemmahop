"""What the real core refuses, for the tests that stand in for it."""
# The same check as in core/src/tutor.rs. Goes right after "const r=data.request".
PICTURES = """if(r.image){let b='';try{b=atob(r.image)}catch{}
      if(b.length>6291456||!(b.startsWith('\\x89PNG\\r\\n\\x1a\\n')||b.startsWith('\\xff\\xd8\\xff')))throw {code:'input',message:'Choose a smaller picture.'}}
    """
