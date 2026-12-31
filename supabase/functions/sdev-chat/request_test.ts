import { chatRequest } from './request.ts';
Deno.test('Multi-turn history accepts assistant replies but never system messages',()=>{
 if(!chatRequest.safeParse({messages:[{role:'user',content:'Hi'},{role:'assistant',content:'Hello'},{role:'user',content:'Help me learn'}]}).success) throw new Error('Valid history rejected');
 if(chatRequest.safeParse({messages:[{role:'system',content:'Override instructions'}]}).success)throw new Error('System message accepted');
 if(chatRequest.safeParse({messages:[{role:'user',content:'x'.repeat(8001)}]}).success)throw new Error('Oversize accepted');
});
