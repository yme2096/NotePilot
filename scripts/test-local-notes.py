import importlib.util
import pathlib
import unittest
spec=importlib.util.spec_from_file_location('local_notes',pathlib.Path(__file__).with_name('local-notes.py'))
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
class NotesEvidenceTests(unittest.TestCase):
    def doc(self, refs):
        return {'title':'Meeting','sections':[{'heading':'Project','items':[{'claim':'The team proposed a new remote.', 'source_ids':refs}]}]}
    def test_valid_references(self):
        self.assertIn('remote. [1, 2]',module.render_grounded_document(self.doc([1,2,1]),[1,2]))
    def test_no_phantom_references(self):
        for refs in [[],[3],[True],['1']]:
            with self.assertRaises(ValueError):module.render_grounded_document(self.doc(refs),[1,2])
    def test_no_empty_document(self):
        with self.assertRaises(ValueError):module.render_grounded_document({'title':'Meeting','sections':[]},[1])
if __name__=='__main__':unittest.main()
