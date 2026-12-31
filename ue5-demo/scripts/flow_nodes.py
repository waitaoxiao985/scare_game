class Graph:
    """Short helpers for generated Kismet nodes. No Python runtime dependency."""
    def __init__(self, ctx, ed, bel):
        self.ctx, self.ed, self.b = ctx, ed, bel

    def input(self, node, key, value):
        if isinstance(value,(str,float,int)):
            self.ctx._bp_set_pin(node, key, str(value))
        else:
            self.ctx._bp_wire(value, self.b.find_input_pin(node,key), 'Flow.'+key)

    def node(self, method, **kw):
        n = self.ed.add_call_function_node('/Script/Engine.'+method)
        for k,v in kw.items():
            self.input(n,k,v)
        return n

    def var(self,name,owner=None):
        n = self.ed.add_get_member_variable_node(name,owner[0]) if owner else self.ed.add_get_member_variable_node(name)
        if owner:
            self.ctx._bp_wire(owner[1],self.b.find_self_pin(n),'Flow.Read.'+name)
        return self.b.find_result_pin(n)

    def chain(self, prev, node):
        pins = prev if isinstance(prev,list) else [prev]
        self.ctx._bp_wire_all(pins,self.b.find_execute_pin(node),'Flow.Exec')
        return self.b.find_then_pin(node)

    def assign(self,prev,name,value,owner=None):
        n = self.ed.add_set_member_variable_node(name,owner[0]) if owner else self.ed.add_set_member_variable_node(name)
        if owner:
            self.ctx._bp_wire(owner[1],self.b.find_self_pin(n),'Flow.Write.'+name)
        self.input(n,name,value)
        return self.chain(prev,n)

    def test(self,prev,condition):
        n = self.ed.add_branch_node()
        self.ctx._bp_wire(condition,self.b.find_condition_pin(n),'Flow.Test')
        return self.chain(prev,n), self.b.find_else_pin(n)

    def calc(self,fn,**kw):
        return self.b.find_result_pin(self.node('KismetMathLibrary.'+fn,**kw))

    def finish_editor_assets(self, prev, textures=False):
        """The uncooked editor can return placeholder resources even after map load."""
        cmd = self.node("KismetSystemLibrary.GetCommandLine")
        editor = self.node("KismetSystemLibrary.ParseParam", InString=self.b.find_result_pin(cmd), InParam="game")
        yes, skip = self.test(self.chain(prev, cmd), self.b.find_result_pin(editor))
        what = "Texture" if textures else "Asset"
        fence = self.node("KismetSystemLibrary.ExecuteConsoleCommand",
                          Command=f"Editor.Async{what}CompilationFinishAll")
        return [skip, self.chain(yes, fence)]
